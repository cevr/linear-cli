// The budgets: for each Ergo, route and command, the most a build may cost. run.ts --budget and
// mutants.ts hold builds to them; this file, run by itself, measures them anew:
//   ERGO=PATH bun bench/budgets.ts main=PATH head=PATH --route=go|native|shipped [--series=20] [--runs=20]
// "go" and "native" are the offline entry on that route. "shipped" is the entry that ships, on the
// Go route: it alone links what `linear auth` opens the browser with, so its rows are its own and
// no limit for the offline entry. It asks only Linear, so it has the commands that send nothing.
// Both paths are bench/build.ts's. Each series is one run.ts, main and head interleaved. "measured"
// is the median of the series, "spread" the farthest one was from it, and "margin" what a build may
// be above it: twice the spread, and no less than `least`. A row whose limit would rise is named.
// The size of the program is no command's: its row is "binary".
// No limit may be above the first budgets', which budgets-base.json keeps: a new measure is capped
// at them, budgetFor refuses a file that breaks this, and `bun bench/budgets.ts --check` names each
// limit that does, exit 1. A margin below 0 is such a cap: the build that was measured is over.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Budgeted, budgeted, toolchain } from "./build";

/** The commands that send no request, for run.ts --only. */
export const sendNothing = "--only=version,help,issue-view-help,unknown";

const counts = ["instructions", "allocs", "footprint", "faults", "bytes"] as const;
type Count = (typeof counts)[number];
type Held = { main: number; measured: number; spread: number; margin: number };
type Rows = Record<string, Partial<Record<Count, Held>>>;
type File = { note: string; ergo: Record<string, Record<string, Rows>> };
type Row = Record<string, unknown> & { low?: Record<string, number> };
export type Seen = Record<string, Record<string, Row>>;

/** The least margin of a count. Go's scheduler makes an allocation more now and then. A footprint moves by pages of 16 KB. */
type Least = Record<Count, (measured: number) => number>;
const leastOfGo: Least = {
  instructions: () => 0.003,
  allocs: (measured) => 1 / measured,
  footprint: (measured) => 32768 / measured,
  faults: (measured) => 2 / measured,
  bytes: () => 0.001,
};
const least: Record<Budgeted, Least> = {
  go: leastOfGo,
  shipped: leastOfGo,
  native: {
    instructions: () => 0.001,
    allocs: () => 0,
    footprint: (measured) => 16384 / measured,
    faults: (measured) => 1 / measured,
    bytes: () => 0.001,
  },
};
const file = join(import.meta.dir, "budgets.json");
const read = (): File => JSON.parse(readFileSync(file, "utf8")) as File;
const cost = (row: Row, count: Count) => Number(row.low?.[count] ?? row[count]);
const limit = (held: Held) => held.measured * (1 + held.margin);

type First = Record<string, Partial<Record<Count, { measured: number; error: number }>>>;
const base = JSON.parse(readFileSync(join(import.meta.dir, "budgets-base.json"), "utf8")) as Record<
  Budgeted,
  First
>;
/** The limit of the first budgets. Each count is a whole number, so a limit is one too. */
function baseLimit(route: Budgeted, command: string, count: Count): number | undefined {
  const first = base[route][command]?.[count];
  return first && Math.floor(first.measured * (1 + first.error));
}

/** The row with its limit no higher than the first budgets'. */
export function capped(route: Budgeted, command: string, count: Count, held: Held): Held {
  const most = baseLimit(route, command, count);
  if (most === undefined || Math.floor(limit(held)) <= most) return held;
  return { ...held, margin: Math.ceil((most / held.measured - 1) * 1e9) / 1e9 };
}

/** One line for each limit that is above the first budgets', or gone. */
export function raised({ ergo }: File): string[] {
  const lines: string[] = [];
  for (const [commit, budget] of Object.entries(ergo))
    for (const route of budgeted.filter((r) => r !== "shipped" || r in budget))
      for (const [command, row] of Object.entries(base[route]))
        for (const count of Object.keys(row) as Count[]) {
          const most = baseLimit(route, command, count)!;
          const held = budget[route]?.[command]?.[count];
          const now = held ? Math.floor(limit(held)) : "none";
          if (now === "none" || now > most)
            lines.push(`RAISED ${commit} ${route} ${command} ${count}: limit ${now}, base ${most}`);
        }
  return lines;
}

export function budgetFor(route: string): Rows {
  const book = read();
  const higher = raised(book);
  if (higher.length > 0) throw new Error(higher.join("\n"));
  const { ergo } = book;
  const rows = ergo[toolchain()]?.[route];
  if (!rows)
    throw new Error(
      `no ${route} budget for Ergo ${toolchain()}: there is one for ${Object.keys(ergo).join(", ")}`,
    );
  return rows;
}

/** One line for each count of the build that is over its budget. */
export function over(budget: Rows, build: string, seen: Seen): string[] {
  const lines: string[] = [];
  const all = Object.entries(seen).filter(([, rows]) => rows[build]);
  for (const [command, rows] of [
    ...all,
    ...all.slice(0, 1).map(([, r]) => ["binary", r] as const),
  ]) {
    const row = rows[build]!;
    for (const count of counts) {
      const held = budget[command]?.[count];
      if (!held) continue;
      const now = cost(row, count);
      // Not a number: the build was not made by bench/build.ts, so nothing counted it.
      if (now <= limit(held)) continue;
      const by = ((now / held.measured - 1) * 100).toFixed(2);
      lines.push(
        `OVER BUDGET ${build} ${command} ${count} ${now}, measured ${held.measured}, +${by}%, margin ${(held.margin * 100).toFixed(2)}%`,
      );
    }
  }
  return lines;
}

function check() {
  const higher = raised(read());
  for (const line of higher) console.log(line);
  if (higher.length > 0) process.exitCode = 1;
  else console.log("no limit is above the first budgets'");
}

function measure() {
  const option = (name: string, or: string) =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
  const route = option("route", "");
  if (route !== "go" && route !== "native" && route !== "shipped")
    throw new Error("--route=go|native|shipped");
  const builds = process.argv.slice(2).filter((a) => /^(main|head)=/.test(a));
  if (builds.length !== 2) throw new Error("name main=PATH and head=PATH");
  const scratch = mkdtempSync(join(tmpdir(), "linear-budgets-"));
  const series: Seen[] = [];
  for (let i = 0; i < Number(option("series", "20")); i++) {
    const json = join(scratch, "series.json");
    const args = [join(import.meta.dir, "run.ts"), ...builds, `--json=${json}`, "--steady"];
    if (route === "shipped") args.push(sendNothing);
    const done = spawnSync("bun", [...args, `--runs=${option("runs", "20")}`], {
      encoding: "utf8",
    });
    if (done.status !== 0) throw new Error(done.stderr);
    series.push(JSON.parse(readFileSync(json, "utf8")) as Seen);
  }
  rmSync(scratch, { recursive: true });
  const middle = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!;
  const book = read();
  const old = book.ergo[toolchain()]?.[route];
  const rows: Rows = {};
  const named = Object.keys(series[0]!).filter((c) => c !== "empty C");
  for (const command of [...named, "binary"]) {
    for (const count of counts) {
      if ((count === "bytes") !== (command === "binary")) continue;
      const from = command === "binary" ? named[0]! : command;
      const of = (build: string) => series.map((s) => cost(s[from]![build]!, count));
      const measured = middle(of("head"));
      const spread = Math.max(...of("head").map((v) => Math.abs(v - measured))) / measured;
      const margin = Math.max(2 * spread, least[route][count](measured));
      const short = (share: number) => Math.ceil(share * 1e5 - 1e-6) / 1e5;
      const held = capped(route, command, count, {
        main: middle(of("main")),
        measured,
        spread: short(spread),
        margin: short(margin),
      });
      const was = old?.[command]?.[count];
      if (was && limit(held) > limit(was))
        console.log(
          `HIGHER ${command} ${count}: ${limit(was).toFixed(0)} to ${limit(held).toFixed(0)}`,
        );
      (rows[command] ??= {})[count] = held;
    }
  }
  (book.ergo[toolchain()] ??= {})[route] = rows;
  writeFileSync(file, JSON.stringify(book, null, 1) + "\n");
}

if (import.meta.main) {
  if (process.argv.includes("--check")) check();
  else measure();
}
