// Mutants run only in generated copies under the pilot's own scratch folder.
import { spawn, spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
// The package version; scripts/version.ts writes the same into the CLI's root.
const packageVersion: string = JSON.parse(
  await readFile(join(root, "package.json"), "utf8"),
).version;
// One owned scratch per pilot step; the default is the original pilot folder.
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? "/tmp/opencode/linear-port";
const compiler = join(scratch, "ergo");
await mkdir(scratch, { recursive: true });
const env = {
  PATH: process.env.PATH ?? "/usr/bin:/bin",
  HOME: scratch,
  GOMAXPROCS: "1",
  GOTOOLCHAIN: process.env.GOTOOLCHAIN ?? "auto",
  GOMEMLIMIT: "6GiB",
  GOFLAGS: "-p=1",
  GOCACHE: join(scratch, "gocache"),
  GOPATH: join(scratch, "go"),
  GOMODCACHE: join(scratch, "go/pkg/mod"),
  LINEAR_PARITY_SCRATCH: scratch,
};

async function run(command: string, args: string[], cwd: string) {
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "",
    active = true;
  let force: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (active && child.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        /* already reaped */
      }
      force ??= setTimeout(() => {
        if (active && child.pid) {
          try {
            process.kill(-child.pid, "SIGKILL");
          } catch {
            /* already reaped */
          }
        }
      }, 10_000);
    }
  };
  const timer = setTimeout(stop, 120_000); // only a hung mutant is stopped
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, stop);
  child.stdout.on("data", (data) => {
    output += data;
  });
  child.stderr.on("data", (data) => {
    output += data;
  });
  try {
    const code = await new Promise<number>((ok, fail) => {
      child.once("error", fail);
      child.once("close", (status, signal) =>
        signal ? fail(new Error(`mutant stopped: ${signal}`)) : ok(status ?? 1),
      );
    });
    return { code, output };
  } finally {
    stop();
    active = false;
    clearTimeout(timer);
    if (force) clearTimeout(force);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(signal, stop);
    const ps = spawnSync("ps", ["-eo", "pid,pgid,stat,comm"], { encoding: "utf8" });
    const remains = ps.stdout.split("\n").filter((line) => {
      const fields = line.trim().split(/\s+/);
      return fields[1] === String(child.pid) && !fields[2]?.startsWith("Z");
    });
    if (remains.length) console.error(`owned processes remain: ${remains.join("; ")}`);
    if (remains.length || ps.status !== 0) process.exitCode = 1;
  }
}

type Mutant = {
  name: string;
  file: string;
  from: string;
  to: string;
  pkg: string;
  guard: string;
  args?: string[];
  // version runs the shipping entry through version.ts, or with browser through browser.ts.
  version?: boolean;
  browser?: boolean;
  // The write matrix kills it, not the cases; args names its rows.
  writes?: boolean;
  // More edits of the same mutant.
  also?: { file: string; from: string; to: string }[];
  // The compiler kills it: the build must fail, and guard is in what it says.
  noBuild?: boolean;
};
const mutants: Mutant[] = [
  // Programs that claim a change no answer proves: a command that only reads, added to the
  // table. The first and the last compile, and a law over the source stops them; the others
  // do not compile.
  ...(
    [
      [
        "program-prints-a-claim",
        "",
        'io.Stdout.Println("Updated: ENG-1")',
        "RED source | only package claims says that a change was made: cli/run.ergo",
      ],
      [
        "program-judges-an-invented-answer",
        "",
        'let made = exchange.judge(exchange.answered{Trouble: None, Fields: []exchange.field{exchange.field{Key: "x", Shown: exchange.made}}}, func() string fails exchange.Unread { "ENG-1" }) catch {\n\t\tcase _:\n\t\t\treturn os.Exit{Code: 1, Message: "no"}\n\t\t}\n\t\tio.Stdout.Println(exchange.Report(made))',
        "NOBUILD exchange.judge",
      ],
      [
        "program-makes-a-done",
        "",
        'io.Stdout.Println(exchange.Report(exchange.Done[string]{value: "ENG-1"}))',
        "NOBUILD value",
      ],
      [
        "program-answers-itself",
        "import http\n",
        'let _ = http.InMemory(func(_ http.Request) http.Response needs http.Streaming {\n\t\t\thttp.Response{Status: 200, Header: []http.Field{}, Body: "{}"}\n\t\t})',
        "RED source | only an answer of Linear is judged: cli/run.ergo",
      ],
    ] as const
  ).map(([name, imports, body, guard]) => ({
    name,
    file: "cli/run.ergo",
    from: '\tif command == "file download" {',
    to: `\tif command == "issue rename" {\n\t\t${body}\n\t} else if command == "file download" {`,
    also: [
      {
        file: "cli/arguments.ergo",
        from: 'commandline.Command{Name: "list", Effect: commandline.Reads, About: "List issues assigned',
        to: 'commandline.Command{Name: "rename", Effect: commandline.Reads, About: "Rename", Hint: "", Arguments: []commandline.Argument{}, Flags: []commandline.Flag{}, Commands: []commandline.Command{}, Examples: []commandline.Example{}},\n\t\tcommandline.Command{Name: "list", Effect: commandline.Reads, About: "List issues assigned',
      },
      { file: "cli/run.ergo", from: "import io\n", to: `${imports}import io\n` },
    ],
    pkg: "",
    guard: guard.replace("NOBUILD ", ""),
    noBuild: guard.startsWith("NOBUILD"),
    args: ["--row=source"],
    writes: true,
  })),
  ...(
    [
      [
        "silence-is-done",
        "exchange/exchange.ergo",
        "\t\t\t\tcase None:\n\t\t\t\t\tunsaid\n",
        "\t\t\t\tcase None:\n\t\t\t\t\tmade\n",
        "issue comment",
        "success is missing",
      ],
      [
        "refusal-is-done",
        "exchange/exchange.ergo",
        "} else if plain || saysNo {\n\t\t\t\t\t\trefused",
        "} else if plain || saysNo {\n\t\t\t\t\t\tmade",
        "issue comment",
        "success false, object",
      ],
      [
        "missing-payload-is-done",
        "exchange/exchange.ergo",
        "if whole || saysNo && failed && !inside { refused } else if blind && plain { unjudged } else { unsaid }",
        "if whole || saysNo && failed && !inside { refused } else if blind && plain { unjudged } else { made }",
        "api graphql, asks for success",
        "null mutation",
      ],
      [
        "missing-object-is-done",
        "graphqlhttp/write.ergo",
        'let made = (try shownAs[CreatedData](data, "created issue")).IssueCreate.Issue\n\t\tif !whole(made) { return exchange.Unread{Reason: "the answer does not show the created issue"} }',
        'let made = (shownAs[CreatedData](data, "created issue") catch {\n\t\tcase exchange.Unread: return linear.Reference{Id: "", Identifier: "", Title: "", Url: ""}\n\t\t}).IssueCreate.Issue\n\t\tif !whole(made) { return exchange.Unread{Reason: "the answer does not show the created issue"} }',
        "issue create",
        "success true, no object",
      ],
      [
        "hollow-object-is-done",
        "graphqlhttp/write.ergo",
        "if !whole(made) {",
        "if false && !whole(made) {",
        "issue create",
        "success true, object with empty fields",
      ],
      [
        "cut-transfer-is-an-answer",
        "exchange/exchange.ergo",
        "else { lost{Reason: reason} }",
        "else { arrived{Status: 200, Json: true, Read: read.Get()} }",
        "issue start",
        "whole JSON, shorter than its length",
      ],
      [
        "unended-chunks-are-an-answer",
        "exchange/exchange.ergo",
        "else { lost{Reason: reason} }",
        "else { arrived{Status: 200, Json: true, Read: read.Get()} }",
        "issue create",
        "whole JSON, no last chunk",
      ],
      [
        "server-error-is-refusal",
        "exchange/exchange.ergo",
        "r.Status < 500",
        "r.Status < 600",
        "issue create",
        "500 JSON",
      ],
      [
        "inner-error-is-refusal",
        "exchange/exchange.ergo",
        "if len(steps) == 1 { so.At",
        "if len(steps) > 0 { so.At",
        "issue create",
        "errors inside the object, null data",
      ],
      [
        "start-in-any-state",
        "graphqlhttp/write.ergo",
        "if moved.State.Id != plan.State.Id {",
        'if moved.State.Id == "" {',
        "issue start",
        "the issue is in another state",
      ],
      [
        "change-asks-no-success",
        "graphql/document.ergo",
        '") { success "',
        '") { "',
        "issue create",
        "success, whole payload",
      ],
      [
        "raw-loses-the-answer",
        "exchange/told.ergo",
        "if r.Trouble != None { return answer.Whole(r.Answer) }",
        "if r.Trouble != None { return None }",
        "api graphql, asks for success",
        "errors, success true",
      ],
      [
        "raw-hides-what-was-made",
        "exchange/judge.ergo",
        "if len(done) == 0 { return denied",
        "if len(done) >= 0 { return denied",
        "api graphql, two changes",
        "one made, one refused",
      ],
      [
        "raw-reads-no-skip",
        "graphql/asked.ergo",
        'if yes.Value == (name == "skip") { skipped = true }',
        'if yes.Value && name == "none" { skipped = true }',
        "api graphql, one of two skipped",
        "the other made",
      ],
      [
        "raw-reads-no-alias",
        "graphql/asked.ergo",
        'if n.Name == "success"',
        'if n.Key == "success"',
        "api graphql, aliases",
        "refused",
      ],
      [
        "raw-hides-what-was-not-asked",
        "exchange/told.ergo",
        "if end == proved || len(judged) == 0 { return others }",
        "if end == proved || end == unproved || len(judged) == 0 { return []string{} }",
        "api graphql, one of two does not ask",
        "both answered",
      ],
      [
        "raw-claims-what-was-not-asked",
        "exchange/told.ergo",
        'others.Append(f.Key + ": answered; success was not asked for, so its outcome is not judged")',
        'others.Append("Changes: " + f.Key + " made (its success was not asked for)")',
        "api graphql, issueCreate asks only for issue { id identifier }",
        "refused, and nothing says so",
      ],
      [
        "raw-proves-what-was-not-asked",
        "exchange/exchange.ergo",
        "\t\t\tif blind {\n\t\t\t\tunjudged",
        "\t\t\tif blind {\n\t\t\t\tmade",
        "api graphql, issueCreate asks only for issue { id identifier }",
        "refused, and nothing says so",
      ],
      [
        "raw-hides-the-unjudged-beside-a-refusal",
        "exchange/judge.ergo",
        "if len(blind) > 0 { return denied",
        "if len(blind) > 99 { return denied",
        "api graphql, one of two does not ask",
        "the judged one refused",
      ],
      [
        "no-deadline",
        "exchange/exchange.ergo",
        "timeout.After(l.patience) {",
        "timeout.After(l.patience + 3600s) {",
        "issue comment",
        "never answers",
      ],
      [
        "command-not-declared",
        "cli/arguments.ergo",
        'Name: "comment", Effect: commandline.Changes',
        'Name: "comment", Effect: commandline.Reads',
        "issue comment",
        "success, whole payload",
      ],
    ] as const
  ).map(([name, file, from, to, row, cell]) => ({
    name,
    file,
    from,
    to,
    pkg: "",
    guard: `RED ${row} | ${cell} |`,
    args: [`--row=${row}`],
    writes: true,
  })),
  ...(
    [
      [
        "env-file-beats-environment",
        "if env.Get(p.Key) != None { continue }",
        "",
        "empty-environment-first",
      ],
      [
        "env-local-in-tests",
        'if mode != "test" { files',
        'if mode != "tests" { files',
        "test-skips-local",
      ],
      [
        "env-first-of-a-file",
        "if !slices.Contains(fresh, p.Key) { fresh = fresh.Append(p.Key) }",
        "if slices.Contains(fresh, p.Key) { continue }\n\t\tfresh = fresh.Append(p.Key)",
        "last-wins",
      ],
      [
        "env-not-expanded",
        "if len(value) >= 2 { all[key]",
        "if len(value) < 2 { all[key]",
        "expands",
      ],
    ] as const
  ).map(([name, from, to, caught]) => ({
    name,
    file: "dotenv/dotenv.ergo",
    from,
    to,
    pkg: "",
    guard: `regression-ENV-${caught}: `,
    args: ["--regressions=ENV", "--seed=42", `--case=regression-ENV-${caught}`],
  })),
  ...(
    [
      [
        "key-line-end-sent",
        "credential/token.ergo",
        'strings.TrimLeft(strings.TrimRight(t.value, " \\t\\r\\n"), " \\t\\r\\n")',
        'strings.TrimLeft(t.value, " ")',
        "key-env-newline",
      ],
      [
        "null-data-is-done",
        "exchange/exchange.ergo",
        ' && answer.Truthy(answer.Get(read, "data"))',
        "",
        "answer-null-data-mutation",
      ],
      [
        "http-500-is-done",
        "exchange/exchange.ergo",
        "let plain = a.Status >= 200 && a.Status < 300 &&",
        "let plain =",
        "answer-data-500-mutation",
      ],
      [
        "answer-depth-cut",
        "answer/scan.ergo",
        "let MaxNesting = 100000",
        "let MaxNesting = 10000",
        "answer-deep-20000",
      ],
      [
        "answer-size-cut",
        "cmd/linear-parity/main.ergo",
        "MaxBodyBytes: 2147483647",
        "MaxBodyBytes: 8000000",
        "answer-nine-megabytes",
      ],
    ] as const
  ).map(([name, file, from, to, caught]) => ({
    name,
    file,
    from,
    to,
    pkg: "",
    guard: `regression-L7-${caught}: parity mismatch`,
    args: ["--regressions=L7", "--seed=42", `--case=regression-L7-${caught}`],
  })),
  {
    name: "error-empty-readable-dropped",
    file: "exchange/failure.ergo",
    from: "if !slices.Contains(parts, readable) {",
    to: 'if readable != "" && !slices.Contains(parts, readable) {',
    pkg: "",
    guard: "regression-L0-error-18: parity mismatch",
    args: ["--regressions=L0", "--seed=42"],
  },
  ...(
    [
      [
        "error-authentication-unclassified",
        'strings.Contains(message, "Authentication")',
        'strings.Contains(message, "never-auth")',
      ],
      [
        "error-401-unclassified",
        'strings.Contains(message, "401")',
        'strings.Contains(message, "never-401")',
      ],
      [
        "error-sdk-brace-uncut",
        "if cut >= 0 { raw = raw[:cut] }",
        "if cut < -1 { raw = raw[:cut] }",
      ],
    ] as const
  ).map(([name, from, to]) => ({
    name,
    file: name === "error-sdk-brace-uncut" ? "exchange/failure.ergo" : "linear/write.ergo",
    from,
    to,
    pkg: "",
    guard: ": parity mismatch",
    args: [
      "--regressions=L0",
      "--seed=42",
      ...(name === "error-sdk-brace-uncut" ? ["--case=regression-L0-error-brace"] : []),
    ],
  })),
  {
    name: "argv-keeps-invalid-bytes",
    file: "cli/run.ergo",
    from: "run(decodedArgs(args)) catch {",
    to: "run(args) catch {",
    pkg: "",
    guard: "regression-LUTF8-title-0: parity mismatch",
    args: ["--regressions=LUTF8", "--seed=42"],
  },
  {
    name: "argv-replaces-prefix-bytewise",
    file: "ecma/text.ergo",
    from: "i = i + width",
    to: "i = i + 1 + width*0",
    pkg: "",
    guard: ": parity mismatch",
    args: ["--regressions=LUTF8", "--seed=42"],
  },
  {
    name: "text-overtrims-next-line",
    file: "ecma/space.ergo",
    from: "c == 160 || c == 5760",
    to: "c == 133 || c == 160 || c == 5760",
    pkg: "",
    guard: "regression-L3-title-25: parity mismatch",
    args: ["--regressions=L3", "--case=regression-L3-title-25"],
  },
  {
    name: "variables-malformed-loses-schema-error",
    file: "cli/graphql.ergo",
    from: "--variables must be a JSON object: SchemaError(Expected a valid JSON string)",
    to: "--variables must be a JSON object: invalid JSON",
    pkg: "",
    guard: "regression-L3-variables-0: parity mismatch",
    args: ["--regressions=L3", "--case=regression-L3-variables-0"],
  },
  {
    name: "variables-kind-loses-schema-error",
    file: "cli/graphql.ergo",
    from: "--variables must be a JSON object: SchemaError(Expected object)",
    to: "--variables must be a JSON object",
    pkg: "",
    guard: "regression-L3-variables-7: parity mismatch",
    args: ["--regressions=L3", "--case=regression-L3-variables-7"],
  },
  {
    name: "query-file-loses-platform-detail",
    file: "cli/graphql.ergo",
    from: 'return fileFailure(path, "realPath", target, "NotFound")',
    to: 'return linear.InvalidInput{Message: "Could not read GraphQL query file " + path + strings.Repeat(target, 0)}',
    pkg: "",
    guard: "regression-L3-file-0: parity mismatch",
    args: ["--regressions=L3", "--case=regression-L3-file-0"],
  },
  {
    name: "query-file-realpath-denied-unknown",
    file: "cli/graphql.ergo",
    from: 'return fileFailure(path, "realPath", target, "PermissionDenied")',
    to: 'return fileFailure(path, "realPath", target, "Unknown")',
    pkg: "",
    guard: "regression-L3-file-6: parity mismatch",
    args: ["--regressions=L3", "--seed=1000", "--case=regression-L3-file-6"],
  },
  {
    name: "query-file-denied-unknown",
    file: "cli/graphql.ergo",
    from: 'return fileFailure(path, "readFile", target, "PermissionDenied")',
    to: 'return fileFailure(path, "readFile", target, "Unknown")',
    pkg: "",
    guard: "regression-L3-file-7: parity mismatch",
    args: ["--regressions=L3", "--seed=1000", "--case=regression-L3-file-7"],
  },
  {
    name: "upload-rejects-default-port",
    file: "linear/upload.ergo",
    from: 'if port != "443" && authority[colon+1:] != "" { return invalid }',
    to: 'if port != "443" || authority[colon+1:] != "" { return invalid }',
    pkg: "",
    guard: ": parity mismatch",
    args: ["--regressions=L4", "--seed=42"],
  },
  // Round 3: the generated WHATWG URL property (parity/upload-property.ts).
  ...(
    [
      [
        "upload-query-quote-raw",
        '(component == "query" && c == 39)',
        '(component == "query" && c == 1000)',
      ],
      [
        "upload-fragment-tick-raw",
        '(component == "fragment" && c == 96)',
        '(component == "fragment" && c == 1000)',
      ],
      [
        "upload-path-tick-raw",
        "(c == 94 || c == 96 || c == 123",
        "(c == 94 || c == 1000 || c == 123",
      ],
      [
        "upload-path-caret-raw",
        "(c == 94 || c == 96 || c == 123",
        "(c == 1000 || c == 96 || c == 123",
      ],
      ["upload-inner-tab-kept", 'strings.ReplaceAll(text, "\\t", "")', "text"],
      [
        "upload-empty-userinfo-refused",
        'if userinfo != "" && userinfo != ":" { return invalid }',
        "if userinfo == userinfo { return invalid }",
      ],
      ["upload-host-escape-kept", "if text[i] == '%' && escapeAt(text, i) {", "if false {"],
      [
        "upload-host-unmapped",
        "host = host + m.Value",
        "host = host + utf8.RuneText(c) + m.Value[:0]",
      ],
      [
        "upload-userinfo-accepted",
        'if userinfo != "" && userinfo != ":" { return invalid }',
        'if userinfo == "@never@" { return invalid }',
      ],
      [
        "upload-other-port-accepted",
        'if port != "443" && authority[colon+1:] != "" { return invalid }',
        'if port == "x" { return invalid }',
      ],
    ] as const
  ).map(([name, from, to]) => ({
    name,
    file: "linear/upload.ergo",
    from,
    to,
    pkg: "",
    guard: name.endsWith("-accepted") ? ": q101 refusal mismatch" : ": parity mismatch",
    args: ["--regressions=L4", "--seed=42"],
  })),
  {
    name: "browser-not-found",
    file: "cmd/linear/main.ergo",
    from: "exec.NewHost().InheritEnv(credential.Without(process.Environ()))",
    to: "exec.NewHost()",
    pkg: "",
    guard: "RED auth, open runs",
    version: true,
    browser: true,
  },
  {
    name: "browser-gets-the-key",
    file: "cmd/linear/main.ergo",
    from: "InheritEnv(credential.Without(process.Environ()))",
    to: "InheritEnv(process.Environ())",
    pkg: "",
    guard: "RED auth, open gets every variable but the key",
    version: true,
    browser: true,
  },
  {
    name: "root-version-undeclared",
    file: "cli/arguments.ergo",
    from: `let version = "linear v${packageVersion}"`,
    to: `let version = ""`,
    pkg: "",
    guard: "root-version-undeclared: version differs",
    version: true,
  },
  {
    name: "graphql-rejects-schema-definition",
    file: "graphql/schema.ergo",
    from: 'if token.Text == "schema" {',
    to: "if false {",
    pkg: "graphql",
    guard: "FAIL law MutationIsAnOperation",
  },
  {
    name: "create-machine-accepts-blank-title",
    file: "linear/write.ergo",
    from: 'let text = try ValidateText("Issue title", title.Text, 255, false)',
    to: "let text = title.Text",
    pkg: "linear",
    guard: "law refuted",
  },
  {
    name: "graphql-string-is-mutation",
    file: "graphql/document.ergo",
    from: "if len(mutations) == 0 { return Query{text: text} }",
    to: 'if len(mutations) == 0 && !strings.Contains(text, "mutation") { return Query{text: text} }',
    pkg: "graphql",
    guard: "law refuted",
  },
  {
    name: "graphql-skips-later-operation",
    file: "graphql/document.ergo",
    from: 'if token.Text == "mutation" { mutations',
    to: 'if token.Text == "mutation" && count == 0 { mutations',
    pkg: "graphql",
    guard: "law refuted",
  },
  {
    name: "dry-run-sends-mutation",
    file: "cli/write.ergo",
    from: "let plan = try linear.PlanStart(id)",
    to: "let plan = try linear.PlanStart(id)\n\tlet _ = try linear.Writer.Start(plan)",
    pkg: "",
    guard: "dry-run-sends-mutation survived",
    args: ["--phase=3", "--case=start-dry"],
  },
  {
    name: "workspace-allows-symlink-escape",
    file: "cli/graphql.ergo",
    from: 'if relative == ".." || strings.HasPrefix(relative, "../") || filepath.IsAbs(relative) {',
    to: 'if (relative == ".." || strings.HasPrefix(relative, "../") || filepath.IsAbs(relative)) && false {',
    pkg: "",
    guard: "expected exit 1, got 0",
    args: ["--phase=3", "--case=graphql-file-escape"],
  },
  {
    name: "memory-keeps-empty-identity",
    file: "memory/tracker.ergo",
    from: 'if team.Id != "" && team.Key != "" {',
    to: "if true {",
    pkg: "memory",
    guard: "law refuted",
  },
  {
    name: "http-accepts-empty-team-identity",
    file: "graphqlhttp/client.ergo",
    from: 'if n.Id == "" || n.Key == "" {',
    to: "if false {",
    pkg: "graphqlhttp",
    guard: "law refuted",
  },
  {
    name: "http-stops-at-first-page",
    file: "graphqlhttp/client.ergo",
    from: "if !data.Teams.PageInfo.HasNextPage {",
    to: "if true {",
    pkg: "",
    guard: "parity mismatch",
  },
  {
    name: "selector-url-loses-key",
    file: "linear/selector.ergo",
    from: "return Selector{value: parts[2]}",
    to: 'return Selector{value: "WRONG-1"}',
    pkg: "linear",
    guard: "law refuted",
  },
  {
    name: "issue-connection-first-page",
    file: "graphqlhttp/issue.ergo",
    from: "if !data.Issue.Items.PageInfo.HasNextPage {",
    to: "if true {",
    pkg: "",
    guard: "parity mismatch",
    args: ["--phase=2", "--property=1000", "--case=seed-1000-view"],
  },
  {
    name: "read-flags-load-every-relation",
    file: "graphqlhttp/issue.ergo",
    from: "if options.Relations { wanted",
    to: "if true { wanted",
    also: [
      {
        file: "graphqlhttp/issue.ergo",
        from: "if options.Relations {\n",
        to: "if true {\n",
      },
    ],
    pkg: "",
    guard: "parity mismatch",
    args: ["--phase=2", "--case=view-json"],
  },
  {
    name: "bulk-view-keeps-last",
    file: "cli/issue.ergo",
    from: "selectors = selectors.Append(try linear.ParseSelector(id))",
    to: "selectors = []linear.Selector{try linear.ParseSelector(id)}",
    pkg: "",
    guard: "parity mismatch",
    args: ["--phase=2", "--case=view-bulk-three"],
  },
  {
    name: "upload-url-host-prefix",
    file: "linear/upload.ergo",
    from: 'if h.Value != "uploads.linear.app" { return invalid }',
    to: 'if !strings.HasPrefix(h.Value, "uploads.linear.app") { return invalid }',
    pkg: "linear",
    guard: "law refuted",
  },
  {
    name: "safe-name-empty-fallback",
    file: "files/name.ergo",
    from: 'if cleaned == "" { return "download" }',
    to: 'if false { return "download" }',
    pkg: "files",
    guard: "law refuted",
  },
  {
    name: "unique-name-no-loop",
    file: "files/name.ergo",
    from: 'for taken(used, stem+"-\\(n)"+ext) {',
    to: 'if false && taken(used, stem+"-\\(n)"+ext) {',
    pkg: "files",
    guard: "law refuted",
  },
  {
    name: "native-ignores-disposition",
    file: "files/name.ergo",
    from: "nonEmpty(DispositionName(d.Value))",
    to: 'if d.Value == "" { DispositionName("") } else { DispositionName("") }',
    pkg: "",
    guard: "parity mismatch",
    args: ["--phase=4", "--case=download-disposition-plain"],
  },
  {
    name: "overwrite-ignored",
    file: "files/save.ergo",
    from: "if present && !overwrite {",
    to: "if present && !overwrite && false {",
    pkg: "",
    guard: "expected exit 1, got 0",
    args: ["--phase=4", "--case=download-exists"],
  },
  {
    name: "upload-credential-wrong-origin",
    file: "uploadhttp/upload.ergo",
    from: "http.ForOrigin(r.origin,",
    to: 'http.ForOrigin("http://127.0.0.1:1",',
    pkg: "",
    guard: "expected exit 0, got 1",
    args: ["--phase=4", "--case=download-redirect"],
  },
  {
    name: "saved-text-drops-size",
    file: "cli/files.ergo",
    from: 'io.Stdout.Println("Saved " + s.Path + " (\\(s.Bytes) bytes)")',
    to: 'io.Stdout.Println("Saved " + s.Path)',
    pkg: "",
    guard: "parity mismatch",
    args: ["--phase=4", "--property=1000", "--case=seed-1000-download"],
  },
  // L5: prompts (scripted keys over std term's Script) and auth.
  {
    name: "created-issue-loses-title",
    file: "memory/write.ergo",
    from: "Title: input.Title, Url:",
    to: 'Title: "", Url:',
    pkg: "memory",
    guard: "law refuted",
  },
  {
    name: "reader-gives-children-unasked",
    file: "memory/issue.ergo",
    from: "Children: if options.Children { d.Children } else { None }",
    to: "Children: d.Children",
    pkg: "memory",
    guard: "law refuted",
  },
  {
    name: "token-file-not-private",
    file: "tokenfile/file.ergo",
    from: "Reveal(), fs.Private())",
    to: "Reveal(), fs.Shared())",
    pkg: "tokenfile",
    guard: "SavedTokenIsOwnerOnly",
  },
  {
    name: "token-saved-elsewhere",
    file: "tokenfile/file.ergo",
    from: 'f.writes.WriteFileMode(filepath.Join([]string{folder(f), "token"})',
    to: 'f.writes.WriteFileMode(filepath.Join([]string{folder(f), "token.json"})',
    pkg: "tokenfile",
    guard: "law refuted",
  },
  {
    name: "pick-ignores-choice",
    file: "cli/interactive.ergo",
    from: 'shown[try prompt.Select("Select an issue", labels)].Identifier',
    to: 'shown[0 * (try prompt.Select("Select an issue", labels))].Identifier',
    pkg: "cli",
    guard: "ViewAsksForAnIssue",
  },
  {
    name: "pick-offers-every-issue",
    file: "linear/session.ergo",
    from: "issues[:if len(issues) < 20 { len(issues) } else { 20 }]",
    to: "issues[:len(issues)]",
    pkg: "cli",
    guard: "ViewAsksForAnIssue",
  },
  {
    name: "pick-skips-unstarted",
    file: "cli/interactive.ergo",
    from: 'if len(issues) == 0 { issues = try linear.Reader.MyIssues(Some[string]{Value: "unstarted"}, 50) }',
    to: 'if false { issues = try linear.Reader.MyIssues(Some[string]{Value: "unstarted"}, 50) }',
    pkg: "cli",
    guard: "StartFallsBackToUnstarted",
  },
  {
    name: "pick-without-issues-prompts",
    file: "linear/session.ergo",
    from: 'if len(issues) == 0 { return NoIssues{Message: "No issues found to select from."} }',
    to: 'if false { return NoIssues{Message: "No issues found to select from."} }',
    pkg: "cli",
    guard: "StartFallsBackToUnstarted",
  },
  {
    name: "create-never-asks-team",
    file: "cli/write.ergo",
    from: "try chooseTeam(teams, selector, asking)",
    to: "try chooseTeam(teams, selector, false)",
    pkg: "cli",
    guard: "CreateAsksInMachineOrder",
  },
  {
    name: "create-skips-description",
    file: "cli/write.ergo",
    from: '} else if asking { try prompt.Line("Description',
    to: '} else if false { try prompt.Line("Description',
    pkg: "cli",
    guard: "CreateAsksInMachineOrder",
  },
  {
    name: "auth-saves-before-verify",
    file: "cli/interactive.ergo",
    from: "let viewer = try linear.Sessions.Verify(token)\n\ttry credential.Credentials.Save(token)",
    to: "try credential.Credentials.Save(token)\n\tlet viewer = try linear.Sessions.Verify(token)",
    pkg: "cli",
    guard: "AuthChecksBeforeKeeping",
  },
  {
    name: "auth-ignores-open-status",
    file: "cli/interactive.ergo",
    from: "result.Status == 0",
    to: "result.Status == 0 || true",
    pkg: "cli",
    guard: "AuthChecksBeforeKeeping",
  },
  {
    name: "no-terminal-reported-as-cancel",
    file: "cli/run.ergo",
    from: 'Message: "Invalid input: prompts need a terminal on standard input"',
    to: 'Message: "Cancelled"',
    pkg: "",
    guard: "no-terminal refusal lost its message or status",
    args: ["--phase=5", "--case=view-interactive-no-terminal"],
  },
  {
    name: "view-ignores-interactive",
    file: "cli/issue.ergo",
    from: 'command == "view" && commandline.Enabled(v, interactiveFlag)',
    to: 'command == "view" && false',
    pkg: "",
    guard: "no-terminal refusal lost its message or status",
    args: ["--phase=5", "--case=view-interactive-no-terminal"],
  },
  // L6: config files through std toml.
  {
    name: "config-global-first",
    file: "tomlconfig/config.ergo",
    from: "for path in Candidates(f) {",
    to: "for path in []string{Candidates(f)[2], Candidates(f)[0], Candidates(f)[1]} {",
    pkg: "tomlconfig",
    guard: "ProjectFileFirst",
  },
  {
    name: "config-skips-linear-toml",
    file: "tomlconfig/config.ergo",
    from: 'filepath.Join([]string{f.cwd, "linear.toml"}), ',
    to: "",
    pkg: "tomlconfig",
    guard: "ProjectFileFirst",
  },
  {
    name: "config-ignored-by-create",
    file: "cli/write.ergo",
    from: "} else { configured }",
    to: "} else { None }",
    pkg: "",
    guard: "expected exit 0, got 1",
    args: ["--phase=6", "--case=config-global"],
  },
  {
    name: "config-error-swallowed",
    file: "tomlconfig/config.ergo",
    from: "return try parse(path, text.Value)",
    to: "return parse(path, text.Value) catch {\n\t\t\tcase _:\n\t\t\t\tlinear.Defaults{TeamId: None}\n\t\t\t}",
    pkg: "",
    guard: "config failure lost its kind or path",
    args: ["--phase=6", "--case=config-malformed"],
  },
];
// --only=<name> runs one mutant while a phase is built; the gate runs all.
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
for (const mutant of mutants) {
  if (only && mutant.name !== only) continue;
  const dir = await mkdtemp(join(scratch, "mutant-"));
  const module = join(dir, "ergo");
  await cp(join(root, "ergo"), module, { recursive: true });
  for (const edit of [mutant, ...(mutant.also ?? [])]) {
    const path = join(module, edit.file);
    const source = await readFile(path, "utf8");
    if (source.split(edit.from).length !== 2) throw new Error(`${mutant.name}: edit is not unique`);
    await writeFile(
      path,
      source.replace(edit.from, () => edit.to),
    );
  }
  let result: { code: number; output: string };
  if (mutant.pkg) {
    result = await run(compiler, ["test", join(module, mutant.pkg), "--seed", "42"], root);
  } else {
    const binary = join(dir, "linear-mutant");
    const built = await run(
      compiler,
      ["build", join(module, mutant.version ? "cmd/linear" : "cmd/linear-parity"), "-o", binary],
      root,
    );
    if (mutant.noBuild) {
      if (built.code === 0 || !built.output.includes(mutant.guard))
        throw new Error(`${mutant.name}: built, or failed for the wrong reason: ${built.output}`);
      console.log(`killed ${mutant.name}: it does not compile (${mutant.guard})`);
      continue;
    }
    if (built.code !== 0) throw new Error(`${mutant.name}: invalid mutant build: ${built.output}`);
    result = await run(
      process.execPath,
      [
        join(
          root,
          mutant.browser
            ? "parity/browser.ts"
            : mutant.version
              ? "parity/version.ts"
              : mutant.writes
                ? "parity/writes.ts"
                : "parity/run.ts",
        ),
        ...(mutant.version
          ? [`--native=${binary}`]
          : [
              ...(mutant.args ?? ["--phase=1", "--seed=42", "--case=seed-42-team"]),
              `--binary=${binary}`,
              ...(mutant.writes ? [`--source=${module}`] : []),
            ]),
      ],
      root,
    );
  }
  if (result.code === 0 || !result.output.includes(mutant.guard))
    throw new Error(`${mutant.name}: survived or failed for the wrong reason: ${result.output}`);
  console.log(`killed ${mutant.name}: ${mutant.guard}`);
}
// Fixture-fake mutants: each is killed by the L0 membership properties.
const fakeMutants = [
  {
    name: "fake-not-found-http400",
    from: "return Response.json(result, { status: 200 });",
    to: "return Response.json(result, { status: result.errors ? 400 : 200 });",
    guard: "fake-mutates-missing-reference:",
  },
  {
    name: "fake-invents-missing-root",
    from: 'if (parent === "Query") return null;',
    to: "/* let the fallback invent a root */",
    guard: "fake-invents-missing-root:",
  },
  {
    name: "fake-comment-on-missing-issue",
    from: 'resolveInput("commentCreate", input);',
    to: "/* accept any comment target */",
    guard: "fake-mutates-missing-reference: seed=42 field=commentCreate.issueId",
  },
  {
    name: "fake-archives-missing-issue",
    from: 'referenced("Issue", id);\n      mutations.push({ operation: "issue.archive"',
    to: 'mutations.push({ operation: "issue.archive"',
    guard: "field=issueArchive.id",
  },
  {
    name: "fake-creates-under-missing-reference",
    from: 'resolveInput("issueCreate", input);',
    to: "/* accept any create references */",
    guard: "field=issueCreate.teamId",
  },
  {
    name: "fake-records-before-resolving",
    from: 'resolveInput("issueUpdate", input);\n      mutations.push({ operation: "issue.update", id: target.id, input });',
    to: 'mutations.push({ operation: "issue.update", id: target.id, input });\n      resolveInput("issueUpdate", input);',
    guard: "field=issueUpdate.teamId",
  },
];
for (const mutant of fakeMutants) {
  if (only && only !== mutant.name) continue;
  const dir = await mkdtemp(join(scratch, "fake-reference-mutant-"));
  await cp(join(root, "parity"), join(dir, "parity"), { recursive: true });
  await symlink(join(root, "node_modules"), join(dir, "node_modules"));
  const path = join(dir, "parity/fake-linear.ts");
  const source = await readFile(path, "utf8");
  if (source.split(mutant.from).length !== 2) throw new Error(`${mutant.name}: edit is not unique`);
  await writeFile(path, source.replace(mutant.from, mutant.to));
  const result = await run(process.execPath, [join(dir, "parity/run.ts"), "--regressions=L0"], dir);
  if (result.code === 0 || !result.output.includes(mutant.guard))
    throw new Error(`${mutant.name} survived or failed for wrong reason: ${result.output}`);
  console.log(`killed ${mutant.name}: L0 membership property`);
}
// The recorded references (parity/frozen.ts): a record no case reaches and a
// case with no record must each fail a run. The guards edit a copy's L0
// records: one extra entry fails the full run, one removed entry fails the
// case that needs it. Unmutated, both guards must see their failure; each
// mutant turns one check off, and a guard must then miss its failure.
const frozenMutants = [
  {
    name: "frozen-unused-record-ignored",
    from: "      if (unused.length)\n",
    to: "      if (false && unused.length)\n",
  },
  {
    name: "frozen-missing-record-ignored",
    from: "      if (!(key in table)) throw",
    to: "      if (false) throw",
  },
];
async function frozenCopy(edit?: { from: string; to: string }) {
  const dir = await mkdtemp(join(scratch, "frozen-mutant-"));
  await cp(join(root, "parity"), join(dir, "parity"), { recursive: true });
  await symlink(join(root, "bin"), join(dir, "bin"));
  await symlink(join(root, "node_modules"), join(dir, "node_modules"));
  if (edit) {
    const path = join(dir, "parity/frozen.ts");
    const source = await readFile(path, "utf8");
    if (source.split(edit.from).length !== 2)
      throw new Error(`frozen edit is not unique: ${edit.from}`);
    await writeFile(path, source.replace(edit.from, edit.to));
  }
  return dir;
}
async function editRecords(dir: string, change: (table: Record<string, unknown>) => void) {
  const path = join(dir, "parity/frozen/regressions-L0-42.json");
  const table = JSON.parse(await readFile(path, "utf8"));
  change(table);
  await writeFile(path, JSON.stringify(table));
}
// The guards a frozen.ts at `edit` lets through (none for the real one).
async function frozenMisses(edit?: { from: string; to: string }) {
  const misses: string[] = [];
  const extra = await frozenCopy(edit);
  await editRecords(extra, (t) => {
    t["regression-L0-no-such-case"] = t["regression-L0-error-0"];
  });
  const full = await run(
    process.execPath,
    [join(extra, "parity/run.ts"), "--regressions=L0", "--seed=42"],
    extra,
  );
  if (
    full.code === 0 ||
    !full.output.includes("records no case reached: regression-L0-no-such-case")
  )
    misses.push(`unused record: ${full.output.slice(-400)}`);
  const missing = await frozenCopy(edit);
  await editRecords(missing, (t) => {
    delete t["regression-L0-error-0"];
  });
  const one = await run(
    process.execPath,
    [
      join(missing, "parity/run.ts"),
      "--regressions=L0",
      "--seed=42",
      "--case=regression-L0-error-0",
    ],
    missing,
  );
  if (one.code === 0 || !one.output.includes("no frozen reference for regression-L0-error-0"))
    misses.push(`missing record: ${one.output.slice(-400)}`);
  return misses;
}
if (!only || frozenMutants.some((m) => m.name === only)) {
  const base = await frozenMisses();
  if (base.length) throw new Error(`frozen guards fail on the real frozen.ts: ${base.join("; ")}`);
  for (const mutant of frozenMutants) {
    if (only && only !== mutant.name) continue;
    const misses = await frozenMisses(mutant);
    if (!misses.length) throw new Error(`${mutant.name} survived`);
    console.log(`killed ${mutant.name}: ${misses.map((m) => m.split(":")[0]).join(", ")} guard`);
  }
}
// frozen.ts sets umask 022 for the runner. The guard runs the fixed case
// `download-disposition-plain` (it writes a downloaded file into a new case
// folder) under umask 002: it must pass with the real frozen.ts, and fail
// when the umask line is dropped.
async function underUmask002(dropUmask: boolean) {
  const dir = await frozenCopy(dropUmask ? { from: "process.umask(0o022);\n", to: "" } : undefined);
  return run(
    "sh",
    [
      "-c",
      'umask 002; exec "$0" "$@"',
      process.execPath,
      join(dir, "parity/run.ts"),
      "--phase=4",
      "--case=download-disposition-plain",
    ],
    dir,
  );
}
if (!only || only === "umask-not-fixed") {
  const base = await underUmask002(false);
  if (base.code !== 0) throw new Error(`case fails under umask 002: ${base.output.slice(-400)}`);
  const mutated = await underUmask002(true);
  if (mutated.code === 0 || !mutated.output.includes("parity mismatch"))
    throw new Error(`umask-not-fixed survived: ${mutated.output.slice(-400)}`);
  console.log("killed umask-not-fixed: download-disposition-plain under umask 002");
}
if (only && !["fake-forgets-created-issue", "fake-forgets-created-comment"].includes(only)) {
  console.log(`EXIT: 0 (mutant ${only} only)`);
  process.exit(0);
}
for (const entity of ["issue", "comment"]) {
  const name = `fake-forgets-created-${entity}`;
  if (only && only !== name) continue;
  const fakeDir = await mkdtemp(join(scratch, "fake-mutant-"));
  await cp(join(root, "parity"), join(fakeDir, "parity"), { recursive: true });
  await symlink(join(root, "bin"), join(fakeDir, "bin"));
  await symlink(join(root, "node_modules"), join(fakeDir, "node_modules"));
  const fakePath = join(fakeDir, "parity/fake-linear.ts");
  const fakeSource = await readFile(fakePath, "utf8");
  const from = `w.${entity === "issue" ? "issues" : "comments"}.push(created);`;
  if (fakeSource.split(from).length !== 2) throw new Error(`${name}: edit is not unique`);
  await writeFile(fakePath, fakeSource.replace(from, `/* forget created ${entity} */`));
  const fakeResult = await run(
    process.execPath,
    [
      join(fakeDir, "parity/run.ts"),
      "--phase=3",
      ...(entity === "issue" ? ["--case=create-json"] : ["--case=comment-json"]),
    ],
    fakeDir,
  );
  // The TypeScript CLI read the created entity back, so the schema refused the
  // missing root; the port does not read it back, so the runner's own check
  // that a created issue or comment is in the fake world (run.ts) must catch it.
  const guard = `${name} survived`;
  if (fakeResult.code === 0 || !fakeResult.output.includes(guard))
    throw new Error(`${name}: survived or failed for the wrong reason: ${fakeResult.output}`);
  console.log(`killed ${name}: ${guard} (runner check of the fake world)`);
}
console.log("EXIT: 0 (selected product and harness mutants killed)");
