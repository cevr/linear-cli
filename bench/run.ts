// Measures one or more builds of the program against the offline fake only, their runs interleaved
// (A B C, A B C, ...), so the machine's load falls on each alike.
//   bun bench/run.ts [NAME=PARITY_ENTRY ...] [--runs=20] [--only=COMMAND,...] [--json=FILE] [--budget=go|native]
// NAME=PATH is an offline entry (ergo/cmd/linear-parity) of either route; bin/linear-ergo-parity
// when none is named. Compare instructions: wall time is only as quiet as the machine.
// --budget holds every build not named main to that route's rows of bench/budgets.json: exit 1
// above one. Name main too: a build measured alone can differ by a few page faults.
// "error" is how far a median may be off, as a share of it: the larger of the distance between
// the medians of the odd and the even runs, and 1.57 IQR / sqrt(runs).
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { commands, serve } from "./commands";

const root = resolve(import.meta.dir, "..");
const option = (name: string, or: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const runs = Number(option("runs", "20"));
const only = option("only", "").split(",").filter(Boolean);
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
function error(values: number[]) {
  const half = (odd: number) => middle(values.filter((_, i) => i % 2 === odd));
  const s = sorted(values);
  const iqr = s[Math.floor(s.length * 0.75)]! - s[Math.floor(s.length * 0.25)]!;
  const off = Math.max(Math.abs(half(0) - half(1)), (1.57 * iqr) / Math.sqrt(s.length));
  return Number((off / middle(values)).toFixed(4));
}

type Lane = { name: string; path: string; args: string[]; exit: number };
type Row = Record<string, number | string | Record<string, number>>;

/** Runs every lane in turn, runs times and two more to warm the file cache. */
async function measure(lanes: (Lane & { env: Record<string, string>; cwd: string })[]) {
  const seen = lanes.map((): Run[] => []);
  for (let turn = 0; turn < runs + 2; turn++)
    for (let i = 0; i < lanes.length; i++) {
      const lane = lanes[(i + turn) % lanes.length]!; // each build is first as often as the others
      const child = Bun.spawn([meter, "1", lane.path, ...lane.args], {
        cwd: lane.cwd,
        env: lane.env,
        stdout: "pipe",
        stderr: "inherit",
      });
      const text = await new Response(child.stdout).text();
      if ((await child.exited) !== 0) throw new Error(`meter ${lane.path}`);
      const run: Run = JSON.parse(text);
      if (run.exit !== lane.exit) throw new Error(`${lane.name}: exit ${run.exit}`);
      if (turn > 1) seen[(i + turn) % lanes.length]!.push(run);
    }
  return seen.map((all) => ({
    ...Object.fromEntries(metrics.map((m) => [m, middle(all.map((r) => r[m]))])),
    error: Object.fromEntries(metrics.map((m) => [m, error(all.map((r) => r[m]))])),
  }));
}

const out: Record<string, Record<string, Row>> = {};
const home = join(scratch, "home");
mkdirSync(home);
out["empty C"] = {
  floor: (await measure([{ name: "", path: empty, args: [], exit: 0, env: {}, cwd: home }]))[0]!,
};
for (const command of commands) {
  if (only.length > 0 && !only.includes(command.name)) continue;
  // A fake and a home for each build: an issue one creates is not in another's answer.
  const lanes = builds.map(([name, path]) => {
    const cwd = join(home, command.name, name);
    mkdirSync(cwd, { recursive: true });
    const fake = serve(command.server);
    const env = {
      PATH: "/usr/bin:/bin",
      HOME: cwd,
      LINEAR_PARITY_ORIGIN: fake.origin,
      LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
      LINEAR_API_KEY: "pilot-test-token",
      NO_COLOR: "1",
      TZ: "UTC",
    };
    return { ...command, name, path, cwd, env, fake };
  });
  const digests: string[] = [];
  for (const lane of lanes) {
    const once = Bun.spawn([lane.path, ...lane.args], {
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
    digests.push(new Bun.CryptoHasher("sha256").update(`${stdout}\0${stderr}`).digest("hex"));
  }
  if (new Set(digests).size > 1) throw new Error(`${command.name}: the builds print other bytes`);
  const rows = await measure(lanes);
  out[command.name] = Object.fromEntries(
    lanes.map((lane, i) => [
      lane.name,
      { ...rows[i]!, requests: lane.fake.requests.length / (runs + 3), digest: digests[i]! },
    ]),
  );
  for (const lane of lanes) await lane.fake.close();
}
rmSync(scratch, { recursive: true });
const file = option("json", "");
if (file) writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
const route = option("budget", "");
if (route) {
  type Budget = Record<string, { measured: number; error: number }>;
  const held: Record<string, Budget> = (
    await Bun.file(join(import.meta.dir, "budgets.json")).json()
  )[route];
  for (const [command, budget] of Object.entries(held))
    for (const [name, row] of Object.entries(out[command] ?? {}))
      for (const [metric, { measured, error: off }] of Object.entries(budget)) {
        if (name === "main" || Number(row[metric]) <= measured * (1 + off)) continue;
        console.log(
          `OVER BUDGET ${name} ${command}: ${metric} ${row[metric]}, budget ${measured} ±${off * 100}%`,
        );
        process.exitCode = 1;
      }
}
for (const [command, rows] of Object.entries(out)) {
  console.log(command);
  console.table(
    Object.fromEntries(
      Object.entries(rows).map(([name, { error: off, digest: _, ...row }]) => [
        name,
        {
          ...row,
          "error, %": Number(((off as Record<string, number>).instructions! * 100).toFixed(2)),
        },
      ]),
    ),
  );
}
