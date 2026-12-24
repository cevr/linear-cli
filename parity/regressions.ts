import type { Case } from "./corpus";
import { uploadCases } from "./upload-property";

// ECMAScript WhiteSpace + LineTerminator, independent of Go's Unicode table.
// Control validation runs first; vertical tab/form feed therefore still fail.
const whitespace = [
  0x09,
  0x0a,
  0x0b,
  0x0c,
  0x0d,
  0x20,
  0xa0,
  0x1680,
  ...Array.from({ length: 11 }, (_, i) => 0x2000 + i),
  0x2028,
  0x2029,
  0x202f,
  0x205f,
  0x3000,
  0xfeff,
];
const nearWhitespace = [0x85, 0x180e, 0x200b, 0x2060];
const control = (s: string) =>
  Array.from(s).some((c) => {
    const n = c.codePointAt(0)!;
    return n === 0x7f || (n < 0x20 && ![9, 10, 13].includes(n));
  });
type FileState = {
  path: string;
  files: Record<string, string>;
  modes?: Record<string, number>;
  links?: Record<string, string>;
};
// One failing workspace-file state per errno class the port maps (ENOENT,
// ENOTDIR, EISDIR, ELOOP, EACCES), at the step that meets it: realPath (path
// resolution) or readFile. The seed varies names and nesting depth.
function fileStates(seed: number): FileState[] {
  const dir = Array.from({ length: seed % 3 }, (_, i) => `d${seed}-${i}/`).join("");
  const query = "query { viewer { id } }";
  const keep = { [`${dir}keep.graphql`]: query };
  return [
    { path: `${dir}missing-${seed}.graphql`, files: keep },
    { path: `${dir}absent-${seed}/query.graphql`, files: keep },
    {
      path: `${dir}dangling-${seed}.graphql`,
      files: keep,
      links: { [`${dir}dangling-${seed}.graphql`]: `nowhere-${seed}.graphql` },
    },
    {
      path: `${dir}blocked-${seed}/query.graphql`,
      files: { ...keep, [`${dir}blocked-${seed}`]: "not a directory" },
    },
    { path: `${dir}folder-${seed}`, files: { ...keep, [`${dir}folder-${seed}/child`]: query } },
    {
      path: `${dir}loop-${seed}.graphql`,
      files: keep,
      links: { [`${dir}loop-${seed}.graphql`]: `loop-${seed}.graphql` },
    },
    {
      path: `${dir}locked-${seed}/query.graphql`,
      files: { ...keep, [`${dir}locked-${seed}/query.graphql`]: query },
      modes: { [`${dir}locked-${seed}`]: 0o000 },
    },
    {
      path: `${dir}unreadable-${seed}.graphql`,
      files: { ...keep, [`${dir}unreadable-${seed}.graphql`]: query },
      modes: { [`${dir}unreadable-${seed}.graphql`]: 0o000 },
    },
  ];
}

export function regressionCases(phase: string, seed: number): Case[] {
  const make = (
    name: string,
    args: string[],
    status = 0,
    files?: Record<string, string>,
  ): Case => ({
    name: `regression-${phase}-${name}`,
    phase: { L0: 0, L3: 3, L4: 4, L7: 6, LUTF8: 4, ENV: 6 }[phase] ?? 3,
    args,
    seed,
    expectedStatus: status,
    files,
  });
  if (phase === "L0")
    return [
      ...errorCases(seed).map((apiError, i) => ({
        ...make(`error-${i}`, ["api", "graphql", "--query", "{ viewer { id } }"], 1),
        apiError,
      })),
      make("error-brace", ["api", "graphql", "--query", "{ issue(id: {a: 1}) { id } }"], 1),
      make("member", ["issue", "view", "ENG-123", "--json"]),
      make("nonmember", ["issue", "view", `ENG-${900000 + seed}`, "--json"], 1),
      // A mutation on a missing entity is Linear's input error, never a created one.
      make(
        "comment-nonmember",
        ["issue", "comment", `ENG-${900000 + seed}`, "--body", "Ready", "--json"],
        1,
      ),
      make(
        "comment-nonmember-uuid",
        [
          "issue",
          "comment",
          `00000000-0000-4000-8000-${String(900000 + seed).padStart(12, "0")}`,
          "--body",
          "Ready",
          "--json",
        ],
        1,
      ),
    ];
  if (phase === "LUTF8") return invalidArgvCases(seed);
  if (phase === "L3") {
    const scalars = [...whitespace, ...nearWhitespace, 0, 0x7f, 0x41, 0x1f680];
    const texts = scalars.map((n) => String.fromCodePoint(n));
    texts.push(
      whitespace.map((n) => String.fromCodePoint(n)).join(""),
      "\ufeff\u0085\u3000",
      " \u0085 ",
      " \u200b ",
    );
    let state = seed >>> 0;
    // Seeded mixed strings complement the scalar sweep. U+2028/29 have an
    // already-declared JSON encoding difference, so keep them in the blank
    // scalar sweep, not in accepted mixed-string output.
    const mix = scalars.filter((n) => n !== 0 && n !== 0x2028 && n !== 0x2029);
    for (let i = 0; i < 12; i++) {
      let text = "";
      for (let j = 0; j < 1 + (i % 5); j++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        text += String.fromCodePoint(mix[state % mix.length]!);
      }
      texts.push(text);
    }
    const textCases = texts.flatMap((text, i) => {
      const blank = Array.from(text).every((c) => whitespace.includes(c.codePointAt(0)!));
      const status = control(text) || blank ? 1 : 0;
      return [
        make(
          `title-${i}`,
          ["issue", "create", "--team", "ENG", "--title", text, "--dry-run"],
          status,
        ),
        make(`comment-${i}`, ["issue", "comment", "ENG-123", "--body", text, "--dry-run"], status),
      ];
    });
    // argv cannot contain NUL; control acceptance is also covered by the
    // existing CreateReadyTitle law at the public validator seam.
    const malformed = [
      "{",
      `[${seed},`,
      `{"x":${seed},}`,
      `{"x":"\\uZZZZ"}`,
      "true false",
      "",
      '{"x":undefined}',
    ];
    const kinds = [
      "[]",
      `[${seed}]`,
      "null",
      "true",
      "false",
      String(seed),
      JSON.stringify(`value-${seed}`),
    ];
    return [
      ...textCases.filter((c) => !c.args.some((arg) => arg.includes("\0"))),
      ...[...malformed, ...kinds].map((json, i) =>
        make(
          `variables-${i}`,
          ["api", "graphql", "--query", "{ viewer { id } }", "--variables", json],
          1,
        ),
      ),
      ...fileStates(seed).map((file, i) => ({
        ...make(`file-${i}`, ["api", "graphql", "--query-file", file.path], 1, file.files),
        modes: file.modes,
        links: file.links,
      })),
    ];
  }
  if (phase === "L4")
    return uploadCases(seed).map((u, i) => ({
      ...make(`upload-${i}`, ["file", "download", u.url, "--json"], u.status),
      declared: u.declared ? "q101" : undefined,
    }));
  if (phase === "ENV") return envFileCases(seed);
  if (phase === "L7") return [...keyCases(seed), ...answerCases(seed)];
  throw new Error(`Unknown regression phase ${phase}`);
}

// The .env files of the working directory: which file wins, what beats them, and how a
// line is read. A case passes with the fake's key and is refused with any other.
function envFileCases(seed: number): Case[] {
  const key = "pilot-test-token";
  const good = `LINEAR_API_KEY=${key}\n`;
  const bad = "LINEAR_API_KEY=wrong\n";
  type Extra = Partial<Pick<Case, "vars" | "envToken" | "tokenText" | "modes">>;
  const one = (
    name: string,
    text: string,
    status = 0,
  ): [string, Record<string, string>, number, Extra?] => [name, { ".env": text }, status];
  const rows: [string, Record<string, string>, number, Extra?][] = [
    one("plain", good),
    ["local-beats-env", { ".env": bad, ".env.local": good }, 0],
    ["development-beats-env", { ".env": bad, ".env.development": good }, 0],
    ["local-beats-development", { ".env.development": bad, ".env.local": good }, 0],
    ["development-local-first", { ".env.local": bad, ".env.development.local": good }, 0],
    [
      "production",
      { ".env": bad, ".env.development": bad, ".env.production": good },
      0,
      { vars: { NODE_ENV: "production" } },
    ],
    ["test-skips-local", { ".env": good, ".env.local": bad }, 0, { vars: { NODE_ENV: "test" } }],
    [
      "bun-env-first",
      { ".env": bad, ".env.test": good, ".env.production": bad },
      0,
      { vars: { NODE_ENV: "production", BUN_ENV: "test" } },
    ],
    [
      "other-mode",
      { ".env": bad, ".env.staging": bad, ".env.development": good },
      0,
      { vars: { NODE_ENV: "staging" } },
    ],
    ["environment-first", { ".env": bad }, 0, { envToken: key }],
    ["empty-environment-first", { ".env": good }, 1, { envToken: "" }],
    ["token-file-first", { ".env": bad }, 0, { tokenText: `${key}\n` }],
    ["blank-token-file", { ".env": good }, 0, { tokenText: "\n" }],
    ["denied", { ".env": good, ".env.local": bad }, 0, { modes: { ".env.local": 0 } }],
    ["folder", { ".env": good, ".env.local/x": "" }, 0],
    one("no-key", `OTHER=${seed}\n`, 1),
    one("export", `export LINEAR_API_KEY=${key}\n`),
    one("spaces", `  LINEAR_API_KEY  =  ${key}  \n`),
    one("colon", `LINEAR_API_KEY: ${key}\n`),
    one("colon-no-space", `LINEAR_API_KEY:${key}\n`, 1),
    one("comment-line", `# LINEAR_API_KEY=wrong\n${good}`),
    one("comment-after", `LINEAR_API_KEY=${key} # mine\n`),
    one("comment-after-quotes", `LINEAR_API_KEY="${key}" # mine\n`),
    one("hash-in-quotes", `LINEAR_API_KEY="${key}#"\n`, 1),
    one("double-quotes", `LINEAR_API_KEY="${key}"\n`),
    one("single-quotes", `LINEAR_API_KEY='${key}'\n`),
    one("backticks", `LINEAR_API_KEY=\`${key}\`\n`),
    one("unclosed-quote", `LINEAR_API_KEY="${key}\n`, 1),
    one("escaped-newline", `LINEAR_API_KEY="${key}\\n"\n`),
    one("escaped-newline-single", `LINEAR_API_KEY='${key}\\n'\n`, 1),
    one("many-lines", `OTHER="a\nLINEAR_API_KEY=wrong\n"\n${good}`),
    one("last-wins", `${bad}${good}`),
    one("line-ends", `OTHER=1\r\nLINEAR_API_KEY=${key}\r\n`),
    one("mark", `\ufeff${good}`),
    one("bad-line", `what is this\n${good}`),
    one("empty", "LINEAR_API_KEY=\n", 1),
    one("expands", `PART=pilot\nLINEAR_API_KEY=$PART-test-token\n`),
    one("expands-braces", `PART=test\nLINEAR_API_KEY="pilot-\${PART}-\${NONE:-token}"\n`),
    one("expands-in-single", `PART=test\nLINEAR_API_KEY='pilot-$PART-token'\n`),
    one("escaped-dollar", `PART=test\nLINEAR_API_KEY=pilot-\\$PART-token\n`, 1),
    one("expands-later-name", `LINEAR_API_KEY=pilot-$PART-token\nPART=test\n`),
  ];
  return rows.map(([name, files, expectedStatus, extra]): Case => ({
    name: `regression-ENV-${name}`,
    phase: 6,
    args: ["auth", "whoami"],
    seed,
    files,
    expectedStatus,
    noToken: extra?.envToken === undefined,
    ...extra,
  }));
}

// Text around and inside an API key, from the environment and from the token
// file: the original trims the file as String.prototype.trim does, and fetch
// strips the spaces, tabs and line ends around a header's value.
function keyCases(seed: number): Case[] {
  const key = "pilot-test-token";
  const texts: [string, string, envStatus: number, fileStatus: number][] = [
    ["newline", `${key}\n`, 0, 0],
    ["return-newline", `${key}\r\n`, 0, 0],
    ["leading-space", ` ${key}`, 0, 0],
    ["trailing-space", `${key} `, 0, 0],
    ["tabs", `\t${key}\t\r`, 0, 0],
    ["leading-newline", `\n${key}`, 0, 0],
    ["empty", "", 1, 1],
    ["spaces", "  ", 1, 1],
    ["only-newline", "\n", 1, 1],
    ["byte-order-mark", `\ufeff${key}`, 1, 0],
    ["no-break-space", `${key}\u00a0`, 1, 0],
    ["next-line", `${key}\u0085`, 1, 1],
    ["inner-newline", `${key}\n${seed}`, 1, 1],
    ["wide", `${key}\u{1f680}`, 1, 1],
  ];
  const whoami = { phase: 6, args: ["auth", "whoami"], seed };
  const envOnly = (name: string, envToken: string, args: string[], expectedStatus: number) => ({
    ...whoami,
    name: `regression-L7-key-${name}`,
    envToken,
    args,
    expectedStatus,
  });
  const download = ["file", "download", "https://uploads.linear.app/a.txt", "--json"];
  return [
    ...texts.flatMap(([name, text, env, file]): Case[] => [
      envOnly(`env-${name}`, text, whoami.args, env),
      {
        ...whoami,
        name: `regression-L7-key-file-${name}`,
        noToken: true,
        tokenText: text,
        expectedStatus: file,
      },
    ]),
    envOnly(
      "comment-newline",
      `${key}\n`,
      ["issue", "comment", "ENG-123", "--body", "Ready", "--json"],
      0,
    ),
    envOnly("download-newline", `${key}\n`, download, 0),
    envOnly("download-spaces", "  ", download, 1),
    envOnly("download-wide", `${key}\u{1f680}`, download, 1),
  ];
}

// Answers the fake's schema never gives: refused, empty, not JSON, large and
// deep ones. The original takes an answer as done only with HTTP 2xx, a JSON
// Content-Type, truthy data and no errors.
function answerCases(seed: number): Case[] {
  const json = "application/json";
  const raw = ["api", "graphql", "--query", "query { viewer { id } }"];
  const mutation = [
    "api",
    "graphql",
    "--allow-mutation",
    "--query",
    'mutation { issueArchive(id: "ENG-123") { success } }',
  ];
  const view = ["issue", "view", "ENG-123", "--json"];
  const cases: Case[] = [];
  const add = (
    name: string,
    expectedStatus: number,
    body: string,
    { status = 200, type = json, args = raw } = {},
  ) =>
    cases.push({
      name: `regression-L7-answer-${name}`,
      phase: 6,
      seed,
      args,
      answer: { status, type, body },
      expectedStatus,
    });
  const nested = (levels: number) => `${'{"a":'.repeat(levels)}${seed}${"}".repeat(levels)}`;
  const done = `{"data":{"a":${seed}}}`;

  add("null-data", 1, '{"data":null}');
  add("null-data-mutation", 1, '{"data":null}', { args: mutation });
  add("null-data-whoami", 1, '{"data":null}', { args: ["auth", "whoami"] });
  add("null-data-view", 1, '{"data":null}', { args: view });
  add("no-data-mutation", 1, "{}", { args: mutation });
  for (const [i, data] of ["false", "0", '""'].entries())
    add(`falsy-data-${i}`, 1, `{"data":${data}}`);
  for (const [i, data] of ["[]", "{}", "1", "true"].entries())
    add(`truthy-data-${i}`, 0, `{"data":${data}}`);

  for (const [i, errors] of ["null", "0", '""', "false"].entries())
    add(`falsy-errors-${i}`, 0, `{"data":{"a":1},"errors":${errors}}`);
  const refusals = [
    "[]",
    "[{}]",
    "[null]",
    '[{"message":null}]',
    '[{"message":""}]',
    '[{"extensions":{"type":"t"}}]',
    `[{"message":"m${seed}","extensions":null}]`,
    `[{"message":"m${seed}","extensions":{"userPresentableMessage":null}}]`,
  ];
  for (const [i, errors] of refusals.entries())
    add(`errors-${i}`, 1, `{"data":{"a":1},"errors":${errors}}`);
  add("error-text", 1, '{"error":"boom"}', { status: 500 });
  add("error-text-and-errors", 1, '{"error":"boom","errors":[{"message":"bad"}]}', { status: 400 });

  for (const status of [200, 400, 401, 403, 429, 500, 502, 503]) {
    add(`page-${status}`, 1, `<html>Bad ${seed}</html>`, { status, type: "text/html" });
    add(`empty-page-${status}`, 1, "", { status, type: "text/html" });
    add(`data-${status}`, status === 200 ? 0 : 1, done, { status });
    add(`errors-${status}`, 1, '{"errors":[{"message":"nope"}]}', { status });
  }
  add("page-502-list", 1, "<html>Bad</html>", {
    status: 502,
    type: "text/html",
    args: ["issue", "list", "--json"],
  });
  add("data-500-mutation", 1, done, { status: 500, args: mutation });
  add("data-201", 0, done, { status: 201 });
  add("type-charset", 0, done, { type: "application/json; charset=utf-8" });
  add("type-graphql", 1, done, { type: "application/graphql-response+json" });
  add("type-case", 1, done, { type: "Application/JSON" });
  add("byte-order-mark", 0, `\ufeff${done}`);
  add("array", 1, "[]");
  add("string", 1, '"text"');

  // Larger than 8 MB and deeper than std json's default of 10,000 levels,
  // with a small output: the space and the extensions are not printed.
  add("nine-megabytes", 0, `{"data":{"a":${seed}${" ".repeat(9_000_000)}}}`);
  const viewer =
    '{"viewer":{"id":"i","name":"N","email":"e","admin":false,"statusEmoji":null,"statusLabel":null}}';
  add("nine-megabytes-whoami", 0, `{"data":${viewer}${" ".repeat(9_000_000)}}`, {
    args: ["auth", "whoami", "--json"],
  });
  add("deep-100", 0, `{"data":${nested(100)}}`);
  add("deep-20000", 0, `{"data":{"a":1},"extensions":${nested(20_000)}}`);
  add("deep-variables", 0, done, { args: [...raw, "--variables", nested(20_000)] });
  const deep = (open: string, close: string) => open.repeat(5_000) + close.repeat(5_000);
  add("deep-query", 0, done, { args: ["api", "graphql", "--query", `{ a ${deep("{ a ", "}")} }`] });
  add("deep-list", 0, done, {
    args: ["api", "graphql", "--query", `{ a(x: ${deep("[", "]")}) }`],
  });
  return cases;
}

// Every seed reaches the auth substrings (case-sensitive, anywhere), near
// misses and all SDK join branches. The seed changes surrounding error text.
function errorCases(seed: number): NonNullable<Case["apiError"]>[] {
  return ["Authentication", "401", "authentication", "14010", "ordinary"]
    .flatMap((tag) => {
      const text = `failure-${seed}-${tag}-tail`;
      return [text, `${text}: { detail: ${seed} }`].flatMap((message) => [
        { message },
        { message, extensions: { userPresentableMessage: message } },
        { message, extensions: { userPresentableMessage: "" } },
        { message, extensions: { userPresentableMessage: `readable-${seed}` } },
      ]);
    })
    .concat([
      {
        message: `ordinary-${seed}`,
        extensions: { userPresentableMessage: "Authentication required" },
      },
      { message: `ordinary-${seed}`, extensions: { userPresentableMessage: "error 401 here" } },
    ]);
}

// Maximal ill-formed subsequences, not just lone 0xff. Every seed visits bad
// leads, continuations, overlongs, surrogates, >U+10FFFF and truncated prefixes;
// valid neighbours include encoded U+FFFD, which must not be rewritten.
function invalidArgvCases(seed: number): Case[] {
  const invalid = [
    "ff",
    "80bf",
    "c0af",
    "c1bf",
    "e08080",
    "eda080",
    "f0808080",
    "f4908080",
    "f5808080",
    "e282",
    "f09f92",
    "e228a1",
    "f09f41",
    "c2",
    "feff",
  ];
  return invalid.flatMap((hex, i): Case[] => {
    const bytes = Buffer.concat([
      Buffer.from(`a${seed}-é�`),
      Buffer.from(hex, "hex"),
      Buffer.from("😀b"),
    ]);
    const text = bytes.toString("utf8");
    const prefix = "https://uploads.linear.app/";
    return [
      {
        name: `regression-LUTF8-title-${i}`,
        phase: 3,
        seed,
        args: ["issue", "create", "--team", "ENG", "--title", text, "--dry-run"],
        argvBytes: { 5: bytes.toString("hex") },
        expectedStatus: 0,
      },
      {
        name: `regression-LUTF8-body-${i}`,
        phase: 3,
        seed,
        args: ["issue", "comment", "ENG-123", "--body", text, "--dry-run"],
        argvBytes: { 4: bytes.toString("hex") },
        expectedStatus: 0,
      },
      {
        name: `regression-LUTF8-url-${i}`,
        phase: 4,
        seed,
        args: ["file", "download", `${prefix}${text}.txt`, "--json"],
        argvBytes: {
          2: Buffer.concat([Buffer.from(prefix), bytes, Buffer.from(".txt")]).toString("hex"),
        },
        expectedStatus: 0,
      },
    ];
  });
}
