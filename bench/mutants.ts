// Undoes each step of the two climbs, one at a time, in a copy of ergo/, and holds the copy to
// the budgets. Exit 0: each undone step went over a budget, on a command that runs its code, and
// the head itself went over none. Nothing in the checkout is written.
//   ERGO=PATH bun bench/mutants.ts [--only=STEP,...] [--route=go|native] [--runs=20] [--json=FILE]
// A step is undone by edits, or by the reverse of the commit that made it. When the code has moved
// on and an edit finds nothing, or two places, this stops: write the step's undoing anew.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { budgetFor, over, type Seen } from "./budgets";
import { build, type Route, routes } from "./build";

const root = resolve(import.meta.dir, "..");
type Edit = [file: string, from: string | RegExp, to: string];
type Step = {
  name: string;
  /** Whose step it was, as CLIMB.md and JOIN.md number it. */
  from: string;
  /** The commands that run the code of the step: only a budget of theirs catches it. */
  commands: string[];
  edits?: Edit[];
  commit?: string;
};
const start = ["version", "help", "issue-view-help", "unknown"];
const answers = ["api-graphql", "api-graphql-plain", "issue-view", "issue-view-text"];
const lists = ["issue-list", "issue-list-text", "team-list", "project-list"];
const scan = "ergo/answer/scan.ergo";
const issue = "ergo/graphqlhttp/issue.ergo";
const list = "ergo/cli/issue.ergo";

const steps: Step[] = [
  {
    name: "scan-in-runs",
    from: "Opus 1 and 8",
    commands: answers,
    edits: [
      [scan, "import bits\n", ""],
      [
        scan,
        /(func PlainEnd\(s string, start int\) int \{\n)[\s\S]*?(\tfor i < len\(s\) && s\[i\] >= 32)/,
        "$1\tlet mut i = start\n$2",
      ],
    ],
  },
  {
    name: "long-run-not-copied",
    from: "Opus 1",
    commands: answers,
    edits: [[scan, "let runBytes = 4096", "let runBytes = 1073741824"]],
  },
  {
    name: "table-for-short-runs",
    from: "Opus 8",
    commands: answers,
    edits: [
      [
        scan,
        "let short = if start+24 < len(s) { start + 24 } else { len(s) }",
        "let short = start",
      ],
    ],
  },
  {
    name: "key-in-one-step",
    from: "Opus 9",
    commands: answers,
    edits: [
      [
        scan,
        "else if depth > 1 && i+1 < n && part[i] == ':'",
        "else if depth > n && part[i] == ':'",
      ],
      [scan, "else if i+1 < n && part[i] == ',' &&", "else if i > n && part[i] == ',' &&"],
    ],
  },
  {
    name: "value-after-its-colon",
    from: "after the join",
    commands: answers,
    edits: [
      [
        scan,
        "else if depth > 1 && i < n && part[i] == ':'",
        "else if depth > n && i < n && part[i] == ':'",
      ],
    ],
  },
  {
    name: "first-key-with-its-brace",
    from: "after the join",
    commands: answers,
    edits: [[scan, "if !list && i+1 < n && part[i+1]", "if !list && i > n && part[i+1]"]],
  },
  {
    name: "no-bounds-checks-in-a-word",
    from: "after the join",
    commands: answers,
    edits: [[scan, "\tif start < 0 { return 0 }\n", ""]],
  },
  {
    name: "one-request-for-an-issue",
    from: "Opus 2",
    commands: ["issue-view", "issue-view-text"],
    edits: [
      [
        issue,
        'let mut wanted = detailFields + " " + page(labelItems, "")',
        "let wanted = detailFields",
      ],
      [
        issue,
        /\tif options\.\w+ \{ wanted = wanted .*\n\tif .* wanted = .*\n\tif .* wanted = .*\n/,
        "",
      ],
      [issue, "{ compactjson.Member(issue, of.Field) }", "{ None }"],
    ],
  },
  {
    name: "values-by-place",
    from: "Opus 6",
    commands: ["issue-view", "issue-view-text", ...lists],
    edits: [
      [
        "ergo/compactjson/reader.ergo",
        /\tlet r = Reader\{all: list\.all.*\n\tcodec\.Decode\[T\]\(r\) catch \{/,
        '\tif len(list.all.starts) == 0 { return json.Malformed{Offset: 0, Reason: "no value"} }\n\tjson.Decode(json.Codec[T]{MaxBytes: 0, MaxDepth: 0}, list.all.source[list.all.starts[element]:list.all.ends[element]]) catch {',
      ],
    ],
  },
  {
    name: "strings-written-in-runs",
    from: "Opus 4 and 7",
    commands: ["issue-view", "issue-list", "project-list"],
    edits: [
      [
        "ergo/compactjson/writer.ergo",
        "\tlet w Text = written{out: []byte{}, comma: false}\n\tcodec.Encode(v, w)\n\tw.taken()\n",
        "\tjson.Encode(json.Codec[T]{MaxBytes: 0, MaxDepth: 0}, v)\n",
      ],
    ],
  },
  {
    name: "static-answers-first",
    from: "Neon 7",
    commands: start,
    edits: [
      [
        "ergo/cli/run.ergo",
        "needs io.Stdout {\n\tif len(args) == 1 && (args[0]",
        "needs io.Stdout {\n\tif len(args) < 1000 { return false }\n\tif len(args) == 1 && (args[0]",
      ],
    ],
  },
  {
    name: "one-client",
    from: "Neon 7",
    commands: [...lists, "issue-view", "issue-create", "issue-comment"],
    edits: [
      [
        "ergo/cmd/linear-parity/main.ergo",
        "let needsUploads = len(args) > 0 &&",
        "let needsUploads = len(args) > 0 ||",
      ],
    ],
  },
  {
    name: "list-text-built-once",
    from: "Neon 8",
    commands: ["issue-list-text"],
    edits: [
      [
        list,
        '\tlet mut out = strings.NewBuilder()\n\tout.Grow(24 + len(displayed)*96)\n\tout.WriteString("\\nYour Issues:\\n\\n")\n',
        '\tio.Stdout.Println("\\nYour Issues:\\n")\n',
      ],
      [
        list,
        /\t\tout\.WriteString\(" {2}"\)\n\t\tout\.WriteString\(icon\)\n[\s\S]*?50\)\n\t\tout\.WriteByte\('\\n'\)\n/,
        '\t\tio.Stdout.Println("  " + icon + " " + pad(d.Identifier, 10) + " " + pad(stateName, 12) + " " + truncate(d.Title, 50))\n',
      ],
      [
        list,
        /\tif len\(issues\) > limit \{ out\.WriteString\((.*)\\n"\) \}\n\tout\.WriteByte\('\\n'\)\n\tio\.Stdout\.Print\(out\.String\(\)\)\n/,
        '\tif len(issues) > limit { io.Stdout.Println($1") }\n\tio.Stdout.Println("")\n',
      ],
      [
        list,
        /func truncate\([\s\S]*?\n\}\n/,
        `func pad(s string, width int) string { s + strings.Repeat(" ", if units(s) < width { width - units(s) } else { 0 }) }
func truncate(s string, width int) string {
	if units(s) <= width { return s }
	let mut text = ""
	let mut used = 0
	for c in strings.Split(s, "") {
		let n = if len(c) > 3 { 2 } else { 1 }
		if used+n > width-1 {
			if used < width-1 { text = text + "\ufffd" }
			break
		}
		text = text + c
		used = used + n
	}
	text + "…"
}
`,
      ],
    ],
  },
  {
    name: "one-command-tree",
    from: "Neon 9",
    commands: [...start, ...lists],
    commit: "237912f",
    // The help reads it too.
    edits: [
      [
        "ergo/commandline/parse.ergo",
        "func negative(",
        "let globalFlags = []Flag{helpFlag, versionFlag}\n\nfunc negative(",
      ],
    ],
  },
  {
    name: "groups-when-named",
    from: "Neon 11 and 18, done again by the join",
    commands: [...start, ...lists],
    edits: [["ergo/cli/arguments.ergo", /(func named\(.*\n.*\n\t)false/, "$1true"]],
  },
  { name: "help-in-one-builder", from: "Neon 14", commands: start, commit: "753b36c" },
  {
    name: "one-group-for-a-line",
    from: "Neon 11",
    commands: ["issue-view-help", ...lists, "issue-create", "issue-comment"],
    edits: [
      [
        "ergo/cli/arguments.ergo",
        "let first = if len(args) == 0",
        "let first = if len(args) < 1000",
      ],
    ],
  },
  {
    name: "one-issue-command-for-a-line",
    from: "Neon 18",
    commands: ["issue-view-help", "issue-create", "issue-comment"],
    edits: [
      [
        "ergo/cli/arguments.ergo",
        "let word = if len(args) > 1 &&",
        "let word = if len(args) > 1000 &&",
      ],
    ],
  },
  {
    name: "tokens-beside-the-place",
    from: "Neon 15",
    commands: ["api-graphql", "api-graphql-plain"],
    commit: "2095481",
  },
  {
    name: "table-is-one-literal",
    from: "join",
    commands: start,
    edits: [
      [
        scan,
        /let classes = "(?:\\x0[01])+"/,
        'let classes = strings.Repeat("\\x01", 32) + "\\x00\\x00\\x01" + strings.Repeat("\\x00", 57) + "\\x01" + strings.Repeat("\\x00", 34) + strings.Repeat("\\x01", 129)',
      ],
    ],
  },
  {
    name: "words-read-in-place",
    from: "join",
    commands: answers,
    edits: [
      [
        scan,
        /\tif \(c == '0' && end == from\+1\) \|\| spells.*\n/,
        '\tlet text = s[from:end]\n\tif text == "0" || text == "null" || text == "true" || text == "false" { return }\n',
      ],
    ],
  },
  {
    name: "env-path-joined-once",
    from: "join",
    commands: [...lists, "issue-create", "issue-comment"],
    commit: "71be78f",
  },
];

function reverse(commit: string, copy: string) {
  const args = ["show", "-R", "--format=", commit, "--", "ergo", ":!ergo/*_test.ergo"];
  const patch = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (patch.status !== 0) throw new Error(`${commit}: ${patch.stderr}`);
  const applied = spawnSync("git", ["apply", "-"], {
    cwd: copy,
    input: patch.stdout,
    encoding: "utf8",
  });
  if (applied.status !== 0) throw new Error(`${commit}: ${applied.stderr}`);
}

function undo(step: Step, copy: string) {
  if (step.commit) reverse(step.commit, copy);
  for (const [file, from, to] of step.edits ?? []) {
    const path = join(copy, file);
    const text = readFileSync(path, "utf8");
    const found =
      typeof from === "string"
        ? text.split(from).length - 1
        : [...text.matchAll(new RegExp(from, "g"))].length;
    if (found !== 1) throw new Error(`${step.name}: ${found} places in ${file} for ${from}`);
    writeFileSync(
      path,
      typeof from === "string" ? text.replace(from, () => to) : text.replace(from, to),
    );
  }
}

const option = (name: string, or: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? or;
const only = option("only", "").split(",").filter(Boolean);
const chosen = routes.filter((r) => option("route", r) === r);
const wanted = steps.filter((s) => only.length === 0 || only.includes(s.name));
if (wanted.length === 0 || only.some((name) => !steps.some((s) => s.name === name)))
  throw new Error(`the steps are ${steps.map((s) => s.name).join(", ")}`);

const scratch = mkdtempSync(join(tmpdir(), "linear-mutants-"));
process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
type Verdict = { step: string; from: string; route: Route; caught: string[]; seen: Seen };
const verdicts: Verdict[] = [];
let failed = false;
const copy = join(scratch, "copy");
const undone = (step: Step) => {
  rmSync(copy, { recursive: true, force: true });
  cpSync(join(root, "ergo"), join(copy, "ergo"), { recursive: true });
  undo(step, copy);
};
for (const step of wanted) undone(step); // an edit that finds nothing stops here, before the first build
for (const route of chosen) build(root, route, join(scratch, route, "head"));
for (const step of wanted) {
  undone(step);
  let held = false;
  for (const route of chosen) {
    const path = join(scratch, route, "undone");
    build(copy, route, path);
    const json = join(scratch, "seen.json");
    const args = [
      `head=${join(scratch, route, "head")}`,
      `undone=${path}`,
      `--json=${json}`,
      `--budget=${route}`,
    ];
    args.push(`--runs=${option("runs", "20")}`, `--only=${step.commands.join(",")}`);
    // It stops when the two print other bytes: then the undoing changed more than the cost.
    // Exit 1 with the file written is a build over its budget, as an undone one should be.
    const budget = budgetFor(route);
    const measure = () => {
      rmSync(json, { force: true });
      const run = spawnSync("bun", [join(import.meta.dir, "run.ts"), ...args], {
        encoding: "utf8",
      });
      if (!existsSync(json)) throw new Error(`${step.name}, ${route}: ${run.stderr}`);
      return JSON.parse(readFileSync(json, "utf8")) as Seen;
    };
    let seen = measure();
    // The head is measured beside each step, some 40 times in half an hour. Over once is the
    // machine's other load, so both builds are measured anew; over twice is the head.
    const first = over(budget, "head", seen);
    if (first.length > 0) {
      console.log(`measured again, the head was over once: ${first.join("; ")}`);
      seen = measure();
    }
    for (const line of over(budget, "head", seen)) {
      failed = true;
      console.log(`THE HEAD: ${route} ${line}`);
    }
    const caught = over(budget, "undone", seen);
    held ||= caught.length > 0;
    verdicts.push({ step: step.name, from: step.from, route, caught, seen });
    console.log(
      `${caught.length > 0 ? "caught    " : "not caught"} ${step.name} ${route}: ${caught.length} rows`,
    );
    for (const line of caught) console.log(`  ${line.replace("OVER BUDGET undone ", "")}`);
  }
  if (!held) {
    failed = true;
    console.log(`NOT HELD: no budget catches ${step.name}`);
  }
}
const file = option("json", "");
if (file) writeFileSync(file, JSON.stringify(verdicts, null, 1) + "\n");
console.log(failed ? "FAILED" : `all ${wanted.length} steps are held`);
process.exit(failed ? 1 : 0);
