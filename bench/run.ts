// Measures one or more builds of the program against the offline fake only, their runs interleaved
// (A B C, A B C, ...), so the machine's load falls on each alike.
//   bun bench/run.ts [NAME=PARITY_ENTRY ...] [--runs=20] [--only=COMMAND,...] [--json=FILE] [--steady] [--budget=go|native|shipped]
// NAME=PATH is an offline entry (ergo/cmd/linear-parity) of either route; bin/linear-ergo-parity
// when none is named. An entry that bench/build.ts made has its allocations counted too.
// Compare instructions: wall time is only as quiet as the machine.
// Each table holds medians. "error" is how far one may be off, as a share of it: the larger of the
// distance between the medians of the odd and the even runs, and 1.57 IQR / sqrt(runs).
// --steady gives Go one thread. Its collector otherwise keeps every idle thread busy, and how many
// are idle is the machine's load: the same build costs 69 or 72 M instructions. --budget implies it.
// --budget holds every build not named main to that route's rows of bench/budgets.json: exit 1
// above one. It compares "low": the least instructions of any run, and the tenth percentile of the
// other counts. Other load on the machine only adds instructions (interrupts, page faults, cache
// refills), so the least is nearest to the build's own cost, which is there every time. A load can
// lift every run of a minute, so a command over a budget is measured again, up to four times, and
// its lowest "low" is what counts. --json keeps the instructions of every run in "all".
// Each build runs from a copy at a path of one length and depth, because the system looks up every
// folder on the way to a program: 20 bytes and two folders more cost --version 0.2%.
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { budgetFor, over } from "./budgets";
import { padded } from "../scripts/compile";
import { counter } from "./build";
import { commands, environment, serve } from "./commands";

const root = resolve(import.meta.dir, "..");
const option = (name: string, or: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const runs = Number(option("runs", "20"));
const only = option("only", "").split(",").filter(Boolean);
const route = option("budget", "");
const steady = route !== "" || process.argv.includes("--steady");
const named = process.argv
  .slice(2)
  .filter((a) => /^[\w-]+=/.test(a) && !a.startsWith("--"))
  .map((a) => [a.slice(0, a.indexOf("=")), resolve(a.slice(a.indexOf("=") + 1))] as const);
const builds = named.length > 0 ? named : [["head", join(root, "bin/linear-ergo-parity")] as const];

const scratch = mkdtempSync(join(tmpdir(), "linear-bench-"));
function must(command: string, args: string[]) {
  const done = spawnSync(command, args, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command}: ${done.stderr}`);
}
/** A copy of the program at a path of one length and depth. */
function place(program: string, at: number): string {
  const copy = join(padded(scratch, String(at)), "linear");
  copyFileSync(program, copy);
  return copy;
}
const meter = join(scratch, "meter");
must("cc", ["-O2", "-o", meter, join(import.meta.dir, "meter.c")]);
await Bun.write(join(scratch, "empty.c"), "int main(void) { return 0; }\n");
const empty = join(scratch, "empty");
must("cc", ["-Os", "-o", empty, join(scratch, "empty.c")]);

export const metrics = [
  "instructions",
  "cycles",
  "cpu_us",
  "footprint",
  "faults",
  "wall_us",
] as const;
type Run = Record<(typeof metrics)[number] | "exit", number>;
const sorted = (values: number[]) => values.toSorted((a, b) => a - b);
const middle = (values: number[]) => sorted(values)[values.length >> 1]!;
const low = (metric: string, values: number[]) =>
  sorted(values)[metric === "instructions" ? 0 : Math.floor(values.length / 10)]!;
function error(values: number[]) {
  const half = (odd: number) => middle(values.filter((_, i) => i % 2 === odd));
  const s = sorted(values);
  const iqr = s[Math.floor(s.length * 0.75)]! - s[Math.floor(s.length * 0.25)]!;
  const off = Math.max(Math.abs(half(0) - half(1)), (1.57 * iqr) / Math.sqrt(s.length));
  return Number((off / middle(values)).toFixed(4));
}

type Lane = {
  name: string;
  path: string;
  /** The copy of path that is measured. */ program: string;
  args: string[];
  exit: number;
};
type Row = Record<string, number | string | number[] | Record<string, number>>;

type Placed = Lane & { env: Record<string, string>; cwd: string };

/** Runs every lane of every command in turn, runs times and two more to warm the file cache. A
 * burst of other load then falls on a few runs of each command, and not on all the runs of one. */
async function measure(groups: Placed[][]) {
  const seen = groups.map((lanes) => lanes.map((): Run[] => []));
  for (let turn = 0; turn < runs + 2; turn++)
    for (const [g, lanes] of groups.entries())
      for (let i = 0; i < lanes.length; i++) {
        const at = (i + turn) % lanes.length; // each build is first as often as the others
        const lane = lanes[at]!;
        const child = Bun.spawn([meter, "1", lane.program, ...lane.args], {
          cwd: lane.cwd,
          env: lane.env,
          stdout: "pipe",
          stderr: "inherit",
        });
        const text = await new Response(child.stdout).text();
        if ((await child.exited) !== 0) throw new Error(`meter ${lane.program}`);
        const run: Run = JSON.parse(text);
        if (run.exit !== lane.exit) throw new Error(`${lane.name}: exit ${run.exit}`);
        if (turn > 1) seen[g]![at]!.push(run);
      }
  return seen.map((lanes) =>
    lanes.map((all) => ({
      ...Object.fromEntries(metrics.map((m) => [m, middle(all.map((r) => r[m]))])),
      error: Object.fromEntries(metrics.map((m) => [m, error(all.map((r) => r[m]))])),
      low: Object.fromEntries(
        metrics.map((m) => [
          m,
          low(
            m,
            all.map((r) => r[m]),
          ),
        ]),
      ),
      all: all.map((r) => r.instructions),
    })),
  );
}

/** The run with the fewest allocations of ten, when the build can count them: how an answer arrives
 * in pieces moves the count by up to 15. "heap" is all the bytes allocated (Go) or what the heap mapped (native). */
async function allocations(lane: Placed) {
  const file = join(lane.cwd, "..", `${lane.name}.count`);
  const count = counter(lane.path, file);
  if (!count) return {};
  const seen: { allocs: number; heap: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const child = Bun.spawn([count.program, ...lane.args], {
      cwd: lane.cwd,
      env: { ...lane.env, ...count.env },
      stdout: "ignore",
      stderr: "ignore",
    });
    if ((await child.exited) !== lane.exit) throw new Error(`${lane.name}: exit when counted`);
    const [allocs, heap] = readFileSync(file, "utf8").split(" ").map(Number);
    seen.push({ allocs: allocs!, heap: heap! });
    rmSync(file);
  }
  return seen.toSorted((a, b) => a.allocs - b.allocs)[0]!;
}

const out: Record<string, Record<string, Row>> = {};
const home = join(scratch, "home");
mkdirSync(home);
const programs = builds.map(([, path], at) => place(path, at));
const placed: {
  name: string;
  lanes: (Placed & { fake: ReturnType<typeof serve> })[];
  digest: string;
}[] = [];
for (const command of commands) {
  if (only.length > 0 && !only.includes(command.name)) continue;
  // A fake and a home for each build: an issue one creates is not in another's answer.
  const lanes = builds.map(([name, path], at) => {
    const cwd = join(home, command.name, name);
    mkdirSync(cwd, { recursive: true });
    const fake = serve(command.server);
    const env = {
      ...environment(fake, cwd),
      ...(steady ? { GOMAXPROCS: "1" } : {}),
    };
    return { ...command, name, path, program: programs[at]!, cwd, env, fake };
  });
  const digests: string[] = [];
  for (const lane of lanes) {
    const once = Bun.spawn([lane.program, ...lane.args], {
      cwd: lane.cwd,
      env: lane.env,
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr] = await Promise.all([
      new Response(once.stdout).text(),
      new Response(once.stderr).text(),
    ]);
    if ((await once.exited) !== lane.exit) throw new Error(`${command.name}: ${stderr}`);
    // The version is not a difference.
    const text = `${stdout}\0${stderr}`.replace(/linear v\d+\.\d+\.\d+/g, "linear vN");
    digests.push(new Bun.CryptoHasher("sha256").update(text).digest("hex"));
  }
  if (new Set(digests).size > 1) throw new Error(`${command.name}: the builds print other bytes`);
  placed.push({ name: command.name, lanes, digest: digests[0]! });
}
const floor = { name: "", path: empty, program: empty, args: [], exit: 0, env: {}, cwd: home };
const [[bare], ...measured] = (await measure([[floor], ...placed.map((p) => p.lanes)])) as [
  Row[],
  ...Row[][],
];
out["empty C"] = { floor: bare! };
for (const [at, { name, lanes, digest }] of placed.entries()) {
  const rows = measured[at]!;
  const sent = lanes.map((lane) => lane.fake.requests.length / (runs + 3));
  const counts = [];
  for (const lane of lanes) counts.push(await allocations(lane));
  out[name] = Object.fromEntries(
    lanes.map((lane, i) => [
      lane.name,
      {
        ...rows[i]!,
        ...counts[i],
        bytes: statSync(lane.path).size,
        requests: sent[i]!,
        digest,
      },
    ]),
  );
}
if (route) {
  const budget = budgetFor(route);
  const held = builds.map(([name]) => name).filter((name) => name !== "main");
  const above = (seen: typeof out) => held.flatMap((name) => over(budget, name, seen));
  for (let again = 0; again < 4; again++) {
    const high = placed.filter((p) => above({ [p.name]: out[p.name]! }).length > 0);
    if (high.length === 0) break;
    // Other load can last longer than a measure of two short commands does: a tenth of a second.
    await Bun.sleep(1000 * 2 ** again);
    const anew = await measure(high.map((p) => p.lanes));
    for (const [at, { name, lanes }] of high.entries())
      for (const [i, lane] of lanes.entries()) {
        const kept = out[name]![lane.name]!.low as Record<string, number>;
        for (const [metric, value] of Object.entries(anew[at]![i]!.low))
          kept[metric] = Math.min(kept[metric]!, value);
        (out[name]![lane.name]!.all as number[]).push(...(anew[at]![i]!.all as number[]));
        const counted = await allocations(lane);
        const row = out[name]![lane.name]!;
        if (Number(counted.allocs) < Number(row.allocs)) Object.assign(row, counted);
      }
  }
  for (const line of above(out)) {
    console.log(line);
    process.exitCode = 1;
  }
}
for (const { lanes } of placed) for (const lane of lanes) await lane.fake.close();
rmSync(scratch, { recursive: true });
const file = option("json", "");
if (file) writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
for (const [command, rows] of Object.entries(out)) {
  console.log(command);
  console.table(
    Object.fromEntries(
      Object.entries(rows).map(([name, { error: off, digest: _, low: __, all: ___, ...row }]) => [
        name,
        {
          ...row,
          "error, %": Number(((off as Record<string, number>).instructions! * 100).toFixed(2)),
        },
      ]),
    ),
  );
}
