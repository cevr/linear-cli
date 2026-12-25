// Measures the rows' smallest programs on both routes, offline: instructions, peak footprint
// and size, one line each.
//   ERGO=PATH ERGO_STD=PATH bun bench/rows/run.ts
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ergo } from "../../scripts/compile";

const rows = import.meta.dir;
const scratch = mkdtempSync(join(tmpdir(), "linear-rows-"));
const cases: [string, string[]][] = [
  ["chained-append", ["single 20000", "single 80000", "chained 20000", "chained 80000"]],
  ["encode-is-quadratic", ["0", "5000", "20000"]],
  ["cursor-by-mut", ["1000 text", "1000"]],
  ["mut-record-call", ["plain", "call"]],
  ["word-load", ["none", "word"]],
  ["record-decoder-size/fields1", ["null"]],
  ["record-decoder-size/fields16", ["null"]],
  ["string-slice", ["slice", "bytes"]],
  ["start-constants/pieces", [""]],
  ["start-constants/literal", [""]],
  ["list-in-record/record", [""]],
  ["list-in-record/apart", [""]],
  ["builder-in-record/record", [""]],
  ["builder-in-record/local", [""]],
  ["continue-poll/continue", [""]],
  ["continue-poll/else", [""]],
  ["optional-boxes/optional", [""]],
  ["optional-boxes/plain", [""]],
  ["codec-both-ways", [""]],
  ["redacted-weight/with", [""]],
  ["redacted-weight/without", [""]],
  ["http-weight/with", [""]],
  ["http-weight/without", [""]],
  ["split-characters/split", [""]],
  ["split-characters/slice", [""]],
  ["print-in-loop/print", [""]],
  ["print-in-loop/builder", [""]],
  ["start-binds", [""]],
];

function must(command: string, args: string[], cwd = rows): string {
  const done = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 1 << 30 });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${done.stderr}`);
  return done.stdout;
}
const meter = join(scratch, "meter");
must("cc", ["-O2", "-o", meter, join(rows, "../meter.c")]);
function measure(name: string, program: string, args: string[]) {
  const runs = must(meter, ["9", program, ...args])
    .trim()
    .split("\n")
    .map((line): { instructions: number; footprint: number } => JSON.parse(line))
    .toSorted((a, b) => a.instructions - b.instructions);
  const { instructions, footprint } = runs[4]!;
  console.log(
    `${name.padEnd(46)} ${(instructions / 1e6).toFixed(2).padStart(9)}M ${(footprint / 1e6).toFixed(2).padStart(6)} MB ${statSync(program).size} bytes`,
  );
}

const native = process.env.ERGO_NATIVE ?? join(dirname(ergo()), "ergo-self");
for (const [name, inputs] of cases)
  for (const [route, compiler] of [
    ["native", native],
    ["go", ergo()],
  ] as const) {
    const program = join(scratch, "program");
    must(compiler, ["build", "-o", program, name]);
    for (const input of inputs)
      measure(`${route} ${name} ${input}`, program, input.split(" ").filter(Boolean));
    if (name !== "start-binds" || route !== "native") continue;
    // A C program that only names the same imported symbols, and one that names none.
    const names = must("nm", ["-u", program])
      .split("\n")
      .map((line) => line.trim().replace(/^_/, ""))
      .filter((symbol) => symbol && !symbol.includes("tlv_boot"));
    const source = join(scratch, "names.c");
    await Bun.write(
      source,
      `${names.map((n) => `extern char ${n}[];`).join("\n")}\nvoid *volatile t[] = {${names.join(",")}, 0};\nint main(void) { return t[0] == (void *)1; }\n`,
    );
    must("cc", ["-w", "-fno-builtin", "-Os", "-o", program, source]);
    measure(`C, the same ${names.length} imported names`, program, []);
    await Bun.write(source, "int main(void) { return 0; }\n");
    must("cc", ["-Os", "-o", program, source]);
    measure("C, empty", program, []);
  }
rmSync(scratch, { recursive: true });
