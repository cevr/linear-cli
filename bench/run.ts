// Measures the program against the offline fake only.
//   bun bench/run.ts [--binary=PARITY_ENTRY] [--shipped=PATH] [--runs=20] [--json]
//                    [--only=NAME,...] [--digests]
// --binary is an offline entry (ergo/cmd/linear-parity), of either route; --shipped is the
// binary whose size is read. Compare instructions: wall time is only as quiet as the machine.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { commands, serve } from "./commands";
import { sizes } from "./sizes";

const root = resolve(import.meta.dir, "..");
const option = (name: string, or: string) => {
  const args = process.argv.slice(2);
  const at = args.indexOf(`--${name}`);
  if (at >= 0 && args[at + 1]) return args[at + 1]!;
  return args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
};
const binary = resolve(option("binary", join(root, "bin/linear-ergo-parity")));
const shipped = resolve(option("shipped", join(root, "bin/linear-ergo")));
const runs = Number(option("runs", "20"));
const only = option("only", "").split(",").filter(Boolean);
const scratch = mkdtempSync(join(tmpdir(), "linear-bench-"));
const home = join(scratch, "home");
mkdirSync(home);

function must(command: string, args: string[]) {
  const done = spawnSync(command, args, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command}: ${done.stderr}`);
}
const meter = join(scratch, "meter");
must("cc", ["-O2", "-o", meter, join(import.meta.dir, "meter.c")]);
await Bun.write(join(scratch, "empty.c"), "int main(void) { return 0; }\n");
const empty = join(scratch, "empty");
must("cc", ["-Os", "-o", empty, join(scratch, "empty.c")]);

const metrics = ["instructions", "cycles", "cpu_us", "footprint", "faults", "wall_us"] as const;
type Run = Record<(typeof metrics)[number] | "exit", number>;
const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!;

async function measure(program: string, args: string[], env: Record<string, string>) {
  const child = Bun.spawn([meter, String(runs + 2), program, ...args], {
    cwd: home,
    env,
    stdout: "pipe",
    stderr: "inherit",
  });
  const text = await new Response(child.stdout).text();
  if ((await child.exited) !== 0) throw new Error(`meter ${program} ${args.join(" ")}`);
  const all = text
    .trim()
    .split("\n")
    .map((line): Run => JSON.parse(line))
    .slice(2); // the first two warm the file cache
  const row = Object.fromEntries(metrics.map((m) => [m, middle(all.map((r) => r[m]))]));
  // How far the medians of the odd and the even runs are apart.
  const half = (odd: number) =>
    middle(all.filter((_, i) => i % 2 === odd).map((r) => r.instructions));
  const repeat = Math.abs(half(0) - half(1)) / row.instructions!;
  return {
    exits: new Set(all.map((r) => r.exit)),
    row: { ...row, repeat: Number(repeat.toFixed(4)) },
  };
}

const out: Record<string, unknown> = {};
out["floor: empty C"] = (await measure(empty, [], {})).row;
for (const command of commands) {
  if (only.length > 0 && !only.includes(command.name)) continue;
  const fake = serve(command.server);
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: home,
    LINEAR_PARITY_ORIGIN: fake.origin,
    LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
    LINEAR_API_KEY: "pilot-test-token",
    NO_COLOR: "1",
    TZ: "UTC",
  };
  const once = Bun.spawn([binary, ...command.args], {
    cwd: home,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(once.stdout).text(),
    new Response(once.stderr).text(),
  ]);
  if ((await once.exited) !== command.exit) throw new Error(`${command.name}: ${stderr}`);
  const digest = new Bun.CryptoHasher("sha256").update(`${stdout}\0${stderr}`).digest("hex");
  const { exits, row } = await measure(binary, command.args, env);
  if (exits.size !== 1 || !exits.has(command.exit)) throw new Error(`${command.name}: exit`);
  const requests = fake.requests.length / (runs + 3);
  out[command.name] = { ...row, requests, digest };
  await fake.close();
}
const size = { bytes: statSync(shipped).size, ...sizes(shipped) };
rmSync(scratch, { recursive: true });
if (process.argv.includes("--json")) console.log(JSON.stringify({ commands: out, size }, null, 1));
else {
  console.table(out);
  console.table(size.sections);
  console.table(size.packages);
}
