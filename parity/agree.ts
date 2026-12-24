// Runs every suite of the harness against the running original and says how many
// cases give the same bytes, exit status, files and requests, naming the rest
// with why they differ. A difference that is not declared fails the suite.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { originalCommit } from "./original";

const root = resolve(import.meta.dir, "..");
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-measure");
mkdirSync(scratch, { recursive: true });
const suites = [
  "",
  "--seed=42",
  "--property=1000",
  "--regressions=L0 --seed=42",
  "--regressions=L3 --seed=42",
  "--regressions=L4 --seed=42",
  "--regressions=L7 --seed=42",
  "--regressions=LUTF8 --seed=42",
  "--regressions=ENV --seed=42",
  "--usage",
];
const file = join(scratch, "agree.json");
const reasons = new Map<string, string[]>();
const rows: string[] = [];
let equal = 0;
let total = 0;
for (const suite of suites) {
  const args = ["parity/run.ts", "--live", ...suite.split(" ").filter(Boolean)];
  const done = spawnSync(process.execPath, [...args, `--agree=${file}`], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  if (done.status !== 0) throw new Error(`${args.join(" ")}: ${done.stdout}${done.stderr}`);
  const cases: { name: string; reason?: string }[] = JSON.parse(readFileSync(file, "utf8"));
  const same = cases.filter((c) => c.reason === undefined).length;
  equal += same;
  total += cases.length;
  rows.push(`| \`bun ${args.join(" ")}\` | ${same} of ${cases.length} |`);
  for (const c of cases)
    if (c.reason) reasons.set(c.reason, [...(reasons.get(c.reason) ?? []), c.name]);
}
console.log(`
## Agreement with the original

**${equal} of ${total} cases equal** in stdout, stderr, exit status, files and requests, byte for byte,
the original (\`${originalCommit}\`) and the port run side by side (\`bun parity/agree.ts\`). The other
${total - equal} differ only as declared in \`parity/declared-differences.md\`, and are named below.

| Suite | Equal |
| --- | ---: |
${rows.join("\n")}
${[...reasons].map(([why, names]) => `\n- ${why} (${names.length}): ${names.map((n) => `\`${n}\``).join(", ")}`).join("")}`);
