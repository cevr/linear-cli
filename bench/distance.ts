// How far the program is from where the climbs began: main (8e4a22429e) over now, by dimension.
//   ERGO=PATH bun bench/distance.ts main=PATH head=PATH --route=go|native [--runs=20]
// measures two builds of bench/build.ts into results.json, under the Ergo that made them.
//   bun bench/distance.ts
// prints the tables of results.json. A factor above 1 is a gain.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toolchain } from "./build";

const dimensions = [
  ["instructions", "Instructions, M", 1e6],
  ["cpu_us", "CPU, ms", 1e3],
  ["wall_us", "Start to exit, ms", 1e3],
  ["allocs", "Allocations", 1],
  ["heap", "Heap, KB", 1024],
  ["footprint", "Peak, KB", 1024],
] as const;
type Row = Record<string, number>;
type Pair = { main: Row; head: Row };
type Results = Record<string, Record<string, Record<string, Pair>>>;
const file = join(import.meta.dir, "results.json");
const results = JSON.parse(readFileSync(file, "utf8")) as Results;

const args = process.argv.slice(2);
const route = args.find((a) => a.startsWith("--route="))?.slice("--route=".length);
if (route) {
  const scratch = mkdtempSync(join(tmpdir(), "linear-distance-"));
  const json = join(scratch, "run.json");
  const rest = args.filter((a) => !a.startsWith("--route="));
  const run = [join(import.meta.dir, "run.ts"), ...rest, `--json=${json}`];
  const done = spawnSync("bun", run, { encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr);
  const seen = JSON.parse(readFileSync(json, "utf8")) as Record<string, Pair>;
  rmSync(scratch, { recursive: true });
  delete seen["empty C"];
  const kept = [...dimensions.map(([key]) => key), "bytes"];
  const keep = (row: Row): Row => Object.fromEntries(kept.map((key) => [key, row[key]!]));
  (results[toolchain()] ??= {})[route] = Object.fromEntries(
    Object.entries(seen).map(([c, { main, head }]) => [c, { main: keep(main), head: keep(head) }]),
  );
  writeFileSync(file, JSON.stringify(results, null, 1) + "\n");
}

const factor = (main: number, head: number) => {
  const times = main / head;
  return times >= 10 ? times.toFixed(0) : times.toFixed(2);
};
const shown = (value: number, unit: number) =>
  (value / unit).toFixed(unit === 1 || unit === 1024 ? 0 : 1);
for (const [ergo, byRoute] of Object.entries(results))
  for (const [name, commands] of Object.entries(byRoute)) {
    const size = Object.values(commands)[0]!;
    console.log(`\n### Ergo ${ergo}, ${name} route\n`);
    console.log(
      `The program: ${size.main.bytes} to ${size.head.bytes} bytes, ${factor(size.main.bytes!, size.head.bytes!)}x.\n`,
    );
    console.log(`| Command | ${dimensions.map(([, title]) => title).join(" | ")} |`);
    console.log(`| --- |${" ---: |".repeat(dimensions.length)}`);
    for (const [command, { main, head }] of Object.entries(commands)) {
      const cells = dimensions.map(([key, , unit]) => {
        const [from, to] = [main[key]!, head[key]!];
        return `${shown(from, unit)} → ${shown(to, unit)}, ${factor(from, to)}x`;
      });
      console.log(`| ${command} | ${cells.join(" | ")} |`);
    }
  }
