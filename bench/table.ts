// Prints one table from two records of this bench (bench/base.json, bench/head.json).
//   bun bench/table.ts [BEFORE AFTER]
// "floor" is an empty C program on the same machine; the last column is how many times the
// floor the program still costs. A ratio is before / after: larger is better.
type Row = Record<string, number>;
type Route = { commands: Record<string, Row>; size: { bytes: number } };
type Allocs = Record<string, { allocs: number; bytes: number }>;
type Record_ = { go: Route; native: Route; allocs: Allocs };
const [before, after] = await Promise.all(
  [process.argv[2] ?? "bench/base.json", process.argv[3] ?? "bench/head.json"].map(
    (path): Promise<Record_> => Bun.file(path).json(),
  ),
);
const whole = (n: number) => Math.round(n).toLocaleString("en-US");
const times = (n: number) => `${n.toFixed(2)}x`;
const floor = "floor: empty C";
const names = {
  instructions: "instructions",
  cycles: "cycles",
  cpu_us: "CPU, us",
  footprint: "peak footprint, bytes",
  faults: "page faults",
  wall_us: "wall, us",
  requests: "requests",
};
console.log("| Route | Command | Metric | Before | After | Ratio | After / floor |");
console.log("| --- | --- | --- | ---: | ---: | ---: | ---: |");
for (const route of ["go", "native"] as const) {
  const old = before![route];
  const now = after![route];
  for (const command of Object.keys(old.commands)) {
    if (command === floor) continue;
    for (const [metric, name] of Object.entries(names)) {
      const [a, b] = [old.commands[command]![metric]!, now.commands[command]![metric]!];
      if (a === 0) continue;
      const least = now.commands[floor]![metric];
      console.log(
        `| ${route} | ${command} | ${name} | ${whole(a)} | ${whole(b)} | ${times(a / b)} | ${least ? times(b / least) : ""} |`,
      );
    }
    if (route === "go")
      for (const metric of ["allocs", "bytes"] as const) {
        const [a, b] = [before!.allocs[command]![metric], after!.allocs[command]![metric]];
        console.log(
          `| go | ${command} | ${metric === "allocs" ? "allocations" : "allocated, bytes"} | ${whole(a)} | ${whole(b)} | ${times(a / b)} | |`,
        );
      }
  }
  console.log(
    `| ${route} | binary | bytes | ${whole(old.size.bytes)} | ${whole(now.size.bytes)} | ${times(old.size.bytes / now.size.bytes)} | |`,
  );
}
