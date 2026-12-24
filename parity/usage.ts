// Command lines that end in help, a version, a group's hint or a refusal, and
// flags written in every form the original reads. They have no records: the
// original runs beside the port (--live --usage).
import type { Case } from "./corpus";

const id = "ENG-123";
const leaves: Record<
  string,
  { operands: string[]; bool: string[]; text: string[]; whole: string[] }
> = {
  "auth whoami": { operands: [], bool: ["json"], text: [], whole: [] },
  "team list": { operands: [], bool: ["json"], text: [], whole: [] },
  "project list": { operands: [], bool: ["json"], text: [], whole: [] },
  "issue list": { operands: [], bool: ["json"], text: ["state", "s"], whole: ["limit", "n"] },
  "issue view": {
    operands: [id],
    bool: ["json", "comments", "children", "relations"],
    text: [],
    whole: [],
  },
  "issue start": { operands: [id], bool: ["json", "dry-run"], text: [], whole: [] },
  "issue create": {
    operands: [],
    bool: ["json", "dry-run"],
    text: ["title", "description", "team", "parent", "project"],
    whole: ["priority"],
  },
  "issue comment": { operands: [id], bool: ["json", "dry-run"], text: ["body"], whole: [] },
  "issue files": {
    operands: [id],
    bool: ["json", "download", "overwrite"],
    text: ["output-dir", "o"],
    whole: [],
  },
  "file download": {
    operands: ["https://uploads.linear.app/a"],
    bool: ["json", "overwrite"],
    text: ["output-dir", "o"],
    whole: [],
  },
  "api graphql": {
    operands: [],
    bool: ["allow-mutation"],
    text: ["query", "query-file", "variables"],
    whole: [],
  },
};
const groups = ["auth", "team", "project", "issue", "file", "api"];
const dashed = (name: string) => (name.length === 1 ? `-${name}` : `--${name}`);

const lines: string[][] = [
  [],
  ["--help"],
  ["-h"],
  ["--version"],
  ["-v"],
  ["-hv"],
  ["--no-version"],
  ["--help", "--help"],
  ["--help=maybe"],
  ["-h", "issue", "view"],
  ["issue", "-h", "view"],
  ["bogus"],
  ["isue"],
  ["-"],
  ["--"],
  ["--bogus"],
  ["-x"],
  ["--=x"],
  ["--", "issue"],
  ["issue", "--", "list"],
  ["bogus", "issue", "list"],
];
for (const group of groups) {
  if (group !== "auth") lines.push([group]);
  lines.push(
    [group, "--help"],
    [group, "-h"],
    [group, "-v"],
    [group, "bogus"],
    [group, "lst"],
    [group, "--json"],
    [group, "bogus", "more", "--nope"],
    [group, "--", "extra"],
  );
}
for (const [path, leaf] of Object.entries(leaves)) {
  const at = path.split(" ");
  const run = (...rest: string[]) => lines.push([...at, ...rest]);
  run();
  run("--help");
  run("-h");
  run("--version");
  run(...leaf.operands, "--bogus");
  run(...leaf.operands, "-x");
  run(...leaf.operands, "--bogus", "--nope=1", "-xy");
  run(...leaf.operands, "extra", "more");
  run("--", ...leaf.operands, "--json");
  for (const flag of leaf.bool) {
    const f = dashed(flag);
    run(...leaf.operands, f);
    run(f, ...leaf.operands);
    run(...leaf.operands, `${f}=yes`);
    run(...leaf.operands, f, "off");
    run(...leaf.operands, `--no-${flag}`);
    run(...leaf.operands, `--no-${flag}=1`);
    run(...leaf.operands, `--no-${flag}`, "true");
    run(...leaf.operands, `${f}=maybe`);
    run(...leaf.operands, `${f}=`);
    run(...leaf.operands, f, f);
    run(...leaf.operands, f.slice(0, -1));
  }
  for (const flag of [...leaf.text, ...leaf.whole]) {
    const f = dashed(flag);
    run(...leaf.operands, f);
    run(...leaf.operands, f, "--json");
    run(...leaf.operands, `${f}=`);
    run(...leaf.operands, f, "a", f, "b");
    run(...leaf.operands, `${f}x`, "1");
    run(...leaf.operands, f, "1");
  }
  for (const flag of leaf.whole)
    for (const value of [
      "1e1",
      " 5",
      "0x10",
      "+5",
      "Infinity",
      "5.0",
      "1.5",
      ".5",
      "5.",
      "010",
      "1e400",
      "99999999999999999999",
      "-3",
      "-0",
      "abc",
    ])
      for (const rest of [[`${dashed(flag)}=${value}`], [dashed(flag), value]]) run(...rest);
}
// Values a command itself checks, in text and in JSON.
lines.push(
  ["issue", "list", "-s", "started", "-n", "1", "--json"],
  ["issue", "list", "-n5"],
  ["issue", "list", "-sn", "5"],
  ["issue", "list", "--limit", "0"],
  ["issue", "list", "--limit", "251"],
  ["issue", "view", id, "--comments", "--children", "--relations"],
  ["issue", "view", "not an id"],
  ["issue", "comment", id, "--body", ""],
  ["issue", "comment", id, "--body", " \t "],
  ["issue", "create", "--title", "", "--team", "ENG"],
  ["issue", "create", "--title", "T", "--team", "ENG", "--priority", "5"],
  ["issue", "create", "--title", "T", "--team", "ENG", "--priority=-1"],
  ["issue", "create", "--title", "T", "--team", "ENG", "--description", "D", "--priority", "2"],
  ["issue", "create", "--title", "T", "--team", "ENG", "--parent", id, "--json"],
  ["api", "graphql", "--query", "query { viewer { id } }", "--query-file", "q.graphql"],
  ["api", "graphql", "--query", "query { viewer { id } }", "--variables", "[]"],
  ["api", "graphql", "--query", "query { viewer { id } }", "--variables", "{"],
);

const seen = new Set<string>();
export const usageCases: Case[] = lines
  .filter((args) => !seen.has(args.join("\0")) && seen.add(args.join("\0")))
  .map((args, i) => ({ name: `usage-${i}`, phase: 1, args }));

/** On macOS, Bun's realpath opens the file, so an unreadable query file fails
 * one step earlier than on Linux, where the records were made. The port names
 * the step that reads it on both. */
export function originalError(text: string): string {
  if (process.platform !== "darwin") return text;
  return text.replace(
    /PermissionDenied: FileSystem\.realPath (\(\$CASE\/unreadable-)/,
    "PermissionDenied: FileSystem.readFile $1",
  );
}

/** The original's text without what the port does not have: its version, and
 * Effect CLI's own three global flags, whose longest line set the column. */
export function originalText(text: string): string {
  return text
    .split("\n")
    .filter((line) => !/^  --(wizard|completions <|log-level <)/.test(line))
    .map((line) =>
      line.replace(/^  (--help, -h|--version, -v) {2,}/, (_, flag) => `  ${flag.padEnd(17)}`),
    )
    .map((line) => line.replace(/^linear v0\.6\.0$/, "linear v0.7.0"))
    .join("\n");
}
