// Measures the original TypeScript CLI against the Ergo port: size on disk,
// start time, and wall time and peak memory of two reads against the offline
// fake. ergo/measure.sh builds the port, runs this, and keeps the table.
import { spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { arch, cpus, release, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fakeLinear } from "./fake-linear";
import { original, originalCommit } from "./original";
import { world } from "./world";

if (process.platform !== "darwin") throw new Error("measure.sh reads macOS's /usr/bin/time -l");
const root = resolve(import.meta.dir, "..");
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-measure");
const program = original(scratch);
const source = dirname(program);
const runs = 20;

function bytes(path: string): number {
  const info = lstatSync(path);
  if (!info.isDirectory()) return info.size;
  return readdirSync(path).reduce((sum, name) => sum + bytes(join(path, name)), 0);
}

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length / 2;
  return (sorted[Math.floor(middle)]! + sorted[Math.ceil(middle) - 1]!) / 2;
}

const fake = fakeLinear(world(1));
const home = mkdtempSync(join(tmpdir(), "linear-measure-home-"));
const env = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: home,
  LINEAR_PARITY_HOME: home,
  LINEAR_PARITY_ORIGIN: fake.origin,
  LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
  LINEAR_API_KEY: "pilot-test-token",
  NO_COLOR: "1",
  TZ: "UTC",
};

async function once(command: string[]): Promise<{ ms: number; rss: number; out: string }> {
  const start = performance.now();
  const child = Bun.spawn(["/usr/bin/time", "-l", ...command], {
    cwd: home,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const ms = performance.now() - start;
  if (code !== 0) throw new Error(`${command.join(" ")}: exit ${code}: ${err}`);
  return { ms, rss: Number(/(\d+)\s+maximum resident set size/.exec(err)![1]), out };
}

const mb = (n: number) => `${(n / 1e6).toFixed(1)} MB`;
const viaBun = [process.execPath, join(source, "entry.ts")];
const parity = [join(root, "bin/linear-ergo-parity")];
const shipped = [join(root, "bin/linear-ergo")];

try {
  const rows: string[][] = [];
  const packages = bytes(join(source, "node_modules"));
  const sources = bytes(join(source, "src"));
  const runtime = bytes(realpathSync(process.execPath));
  rows.push([
    "Size on disk",
    mb(runtime + sources + packages),
    mb(bytes(program)),
    mb(bytes(shipped[0]!)),
  ]);
  const cases: [string, string[], string[]][] = [
    ["`--help`", ["--help"], shipped],
    ["`issue list --json`", ["issue", "list", "--json"], parity],
    [
      "`issue view ENG-123 --comments --children --relations --json`",
      ["issue", "view", "ENG-123", "--comments", "--children", "--relations", "--json"],
      parity,
    ],
  ];
  for (const [name, args, port] of cases) {
    const commands = [viaBun, [program], port];
    const ms: number[][] = [[], [], []];
    const rss: number[][] = [[], [], []];
    // One unmeasured run each, then in turn, so a slow moment falls on all three.
    const first: string[] = [];
    for (const command of commands) first.push((await once([...command, ...args])).out);
    if (args[0] !== "--help" && new Set(first).size !== 1)
      throw new Error(`${name}: outputs differ`);
    for (let i = 0; i < runs; i++)
      for (const [n, command] of commands.entries()) {
        const result = await once([...command, ...args]);
        ms[n]!.push(result.ms);
        rss[n]!.push(result.rss);
      }
    rows.push([`${name}, wall time`, ...ms.map((v) => `${median(v).toFixed(1)} ms`)]);
    rows.push([`${name}, peak memory`, ...rss.map((v) => mb(median(v)))]);
  }
  const ergo = await Bun.file(join(root, "ergo-toolchain.json")).json();
  const cpu = cpus()[0]!.model;
  const head = ["", "Original, run by Bun", "Original, compiled by Bun", "Ergo"];
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  console.log(`# Measurements

Written by \`ergo/measure.sh\`. Do not edit it.

${[head, ["---", "---:", "---:", "---:"], ...rows].map(line).join("\n")}

- Original: the TypeScript CLI at \`${originalCommit}\` (v0.6.0). Run by Bun, its size is the Bun
  runtime (${mb(runtime)}), its packages (${mb(packages)}) and its sources (${(sources / 1e3).toFixed(0)} kB). Compiled by
  Bun is what v0.6.0 made when it was installed; that also needed Bun and the packages
  at install time, which its size here leaves out.
- Ergo: the size and \`--help\` are the shipped binary's. The two reads use the parity
  binary, the same program with an entry that accepts the offline fake's address.
- Times and memory are the median of ${runs} runs, taken in turn, each through
  \`/usr/bin/time -l\` (maximum resident set size), whose own start is in every time.
  The reads get the same data from a fake Linear on this machine, so no network time
  is in them. Both programs print the same bytes for the two reads.
- Machine: ${cpu}, macOS ${spawnSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).stdout.trim()} (Darwin ${release()}, ${arch()}), Bun ${Bun.version}, Ergo ${ergo.ergo.slice(0, 10)}.`);
} finally {
  await fake.close();
  rmSync(home, { recursive: true });
}
