// Measures the original TypeScript CLI against the Ergo port: size, start time,
// wall time and peak memory of two reads against the offline fake, source lines
// and dependencies. Every row carries the command that made it. ergo/measure.sh
// builds the port, runs this and agree.ts, and keeps ergo/MEASURE.md.
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { arch, cpus, release, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { compile, compileNative } from "../scripts/compile";
import { fakeLinear } from "./fake-linear";
import { original, originalCommit } from "./original";
import { world } from "./world";

if (process.platform !== "darwin") throw new Error("measure.sh reads macOS's /usr/bin/time -l");
const root = resolve(import.meta.dir, "..");
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-measure");
const program = original(scratch);
const source = dirname(program);
const runs = 20;

function median(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length / 2;
  return (sorted[Math.floor(middle)]! + sorted[Math.ceil(middle) - 1]!) / 2;
}

/** The number a shell command prints, run in the repository with $O the original's folder. */
function count(command: string): number {
  const done = spawnSync("/bin/sh", ["-c", command], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, O: source },
  });
  const text = done.stdout.trim();
  if (!/^\d+$/.test(text)) throw new Error(`${command}: ${done.stderr || text}`);
  return Number(text);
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

const whole = (n: number) => n.toLocaleString("en-US");
// A pipe inside a table cell is escaped.
const shown = (command: string) => `\`${command.replaceAll("|", "\\|")}\``;
const viaBun = [process.execPath, join(source, "entry.ts")];

// Both routes of the shipped program and of the parity entry, whose only
// difference is that it accepts the offline fake's address.
const built = (name: string) => join(scratch, name);
const refusal = compileNative("ergo/cmd/linear", built("measure-native"));
const parityRefusal = compileNative("ergo/cmd/linear-parity", built("measure-parity-native"));
if (parityRefusal !== undefined) throw new Error(`linear-parity: ${parityRefusal}`);
delete process.env.ERGO_NATIVE;
for (const [pkg, out] of [
  ["ergo/cmd/linear", "measure-go"],
  ["ergo/cmd/linear-parity", "measure-parity-go"],
] as const)
  compile(pkg, built(out));
const native = built(refusal === undefined ? "measure-native" : "measure-parity-native");
const shipped = [viaBun, [program], [built("measure-go")], [native]];
const parity = [viaBun, [program], [built("measure-parity-go")], [built("measure-parity-native")]];

try {
  const rows: string[][] = [];
  const size = "stat -f %z $P";
  const parts = '"$(realpath "$(which bun)")" $O/src $O/node_modules';
  const sum = "xargs -0 stat -f %z | awk '{s+=$1} END {print s}'";
  const installed = `find ${parts} -type f -print0 | ${sum}`;
  const stat = (path: string) => whole(count(size.replace("$P", `'${path}'`)));
  rows.push([
    "Size, bytes",
    `${shown(size)}; run by Bun: ${shown(installed)}`,
    whole(count(installed)),
    stat(program),
    stat(built("measure-go")),
    refusal === undefined ? stat(built("measure-native")) : `refused; parity entry ${stat(native)}`,
  ]);
  const cases: [string, string[], string[][]][] = [
    ["Start", ["--version"], shipped],
    ["Start, whole help", ["--help"], shipped],
    ["List issues", ["issue", "list", "--json"], parity],
    [
      "One issue with all details",
      ["issue", "view", "ENG-123", "--comments", "--children", "--relations", "--json"],
      parity,
    ],
  ];
  for (const [name, args, commands] of cases) {
    const ms: number[][] = commands.map(() => []);
    const rss: number[][] = commands.map(() => []);
    // One unmeasured run each, then in turn, so a slow moment falls on all of them.
    const first: string[] = [];
    for (const command of commands) first.push((await once([...command, ...args])).out);
    if (!args[0]!.startsWith("--") && new Set(first).size !== 1)
      throw new Error(`${name}: outputs differ`);
    for (let i = 0; i < runs; i++)
      for (const [n, command] of commands.entries()) {
        const result = await once([...command, ...args]);
        ms[n]!.push(result.ms);
        rss[n]!.push(result.rss);
      }
    const command = shown(`/usr/bin/time -l $P ${args.join(" ")}`);
    const least = (values: number[]) => Math.min(...values);
    rows.push([
      `${name}: wall time, ms`,
      command,
      ...ms.map((v) => `${median(v).toFixed(1)} (${least(v).toFixed(1)})`),
    ]);
    rows.push([
      `${name}: peak memory, bytes`,
      command,
      ...rss.map((v) => `${whole(median(v))} (${whole(least(v))})`),
    ]);
  }
  const theirs = `git archive ${originalCommit} src | tar -xOf - | wc -l`;
  const ours =
    "find ergo -name '*.ergo' ! -name '*_test.ergo' ! -path '*/linear-parity/*' | xargs cat | wc -l";
  const lines = [whole(count(theirs)), whole(count(ours))];
  rows.push([
    "Source lines, without tests",
    `${shown(theirs)}; Ergo: ${shown(ours)}`,
    lines[0]!,
    lines[0]!,
    lines[1]!,
    lines[1]!,
  ]);
  const declared = `git show ${originalCommit}:package.json | jq '.dependencies | length'`;
  const required = "grep -c require ergo/ergo.mod";
  const direct = [whole(count(declared)), whole(count(required))];
  rows.push([
    "Dependencies declared",
    `${shown(declared)}; Ergo: ${shown(required)}`,
    direct[0]!,
    direct[0]!,
    direct[1]!,
    direct[1]!,
  ]);
  const all = "cd $O && bun pm ls --all | grep -c '@[0-9]'";
  const total = whole(count(all));
  rows.push(["Packages installed for them", shown(all), total, total, direct[1]!, direct[1]!]);

  const { ergo } = await Bun.file(join(root, "ergo-toolchain.json")).json();
  const head = [
    "",
    "Command",
    "Original, run by Bun",
    "Original, compiled by Bun",
    "Ergo, Go route",
    "Ergo, native",
  ];
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const route =
    refusal === undefined
      ? "The Go route is what ships. The native column is `linear` too,\nbut only for the commands that ask nothing of Linear: its http has no TLS, no deadline and no proxy\n(GAPS.md 1, 5, 7 and 12)."
      : `The Go route is what ships. The native compiler refuses \`linear\` on this platform
(\`ergo-self build ergo/cmd/linear\`):

\`\`\`
${refusal.split("\n")[0]}
\`\`\`

The native column is therefore the parity entry: the same program, except that it accepts the
offline fake's address and cannot start a browser.`;
  console.log(`# Measurements

Written by \`ergo/measure.sh\`. Do not edit it.

${[head, ["---", "---", "---:", "---:", "---:", "---:"], ...rows].map(line).join("\n")}

${route}

- \`$P\` is the column's program and \`$O\` the original's folder, both made by
  \`bun parity/original.ts SCRATCH\` and \`bun scripts/build.ts\`.
- Original: the TypeScript CLI at \`${originalCommit}\` (v0.6.0). Run by Bun, its size counts the Bun
  runtime, its packages and its sources. Compiled by Bun is what v0.6.0 made when it was
  installed; that also needed Bun and the packages then, which its size here leaves out.
- Times and memory are the median of ${runs} warm runs, with the minimum in brackets. The programs
  take turns, each through \`/usr/bin/time -l\`, whose own start is in every time.
- The two issue reads use the parity entry on both Ergo routes. They get the same data from a fake
  Linear on this machine, so no network time is in them, and all four programs print the same bytes.
- Machine: ${cpus()[0]!.model}, macOS ${spawnSync("sw_vers", ["-productVersion"], { encoding: "utf8" }).stdout.trim()} (Darwin ${release()}, ${arch()}), Bun ${Bun.version}, Ergo ${ergo.slice(0, 10)}.`);
} finally {
  await fake.close();
  rmSync(home, { recursive: true });
}
