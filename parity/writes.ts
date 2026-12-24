// The write matrix: every command that changes something, against every kind of answer
// a server can give. A change a command reports is told in one of three ways, and each cell
// says which:
//
//   DONE     exit 0, and what changed: only when the answer proves it
//   REFUSED  exit 1, nothing claimed: Linear said no, or the request never left
//   UNKNOWN  exit 1, says the change may or may not have been made and was not retried
//
// `api graphql` sends a document somebody else wrote, so it has two more:
//
//   PARTLY      exit 1, says which changes Linear refused, that not all of them were, and
//               not to send the document again as it is
//   NOT JUDGED  exit 0, says of each change whose "success" the document did not ask for
//               that its outcome is not judged: Linear answered without errors and refused
//               nothing it was asked about
//
// and it prints Linear's answer in every one of them, whenever JSON arrived. Whatever the
// outcome, it says "made" of a change only when the answer holds its success as true.
//
// The commands come from the program's own table: one that changes something and has no
// row here fails. Two laws over the source hold what no answer can show: only package
// claims has words that claim a change, and only package exchange judges an answer.
// Usage: bun parity/writes.ts --binary=<parity entry> [--source=<the ergo folder>]
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-writes");
mkdirSync(scratch, { recursive: true });
const flag = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const binary = resolve(flag("binary") ?? join(import.meta.dir, "../bin/linear-ergo-parity"));
// --row=NAME runs the rows whose names start so.
const only = flag("row") ?? "";
const deadline = 700;

type Outcome = "DONE" | "REFUSED" | "UNKNOWN" | "PARTLY" | "NOT JUDGED";
type Reply =
  | {
      kind: "http";
      status: number;
      type: string;
      body: string;
      claimed?: number;
      hold?: boolean;
      chunked?: boolean;
    }
  | { kind: "drop" | "silent" | "closed" | "gone" };
type Field = { key: string; asks: boolean; object: Record<string, unknown>; name: string };

const json = (status: number, value: unknown): Reply => ({
  kind: "http",
  status,
  type: "application/json",
  body: typeof value === "string" ? value : JSON.stringify(value),
});
const html = (status: number): Reply => ({
  kind: "http",
  status,
  type: "text/html",
  body: "<h1>gateway</h1>",
});
const payload = (f: Field, success: unknown, object: unknown) => ({
  [f.key]: {
    ...(f.asks ? { success } : {}),
    ...(object === undefined ? {} : { [f.name]: object }),
  },
});
const errors = (path?: (string | number)[]) => [
  { message: "Entity not found", ...(path ? { path } : {}) },
];

// raw is for the raw command, whose report is the data itself: with success true a null
// or absent object is still what Linear answered. bare is for the raw command when its
// document does not ask for "success": no answer proves a change then, so a DONE cell is
// NOT JUDGED without being told so here.
type Cell = [string, Outcome, (f: Field) => Reply, { raw?: Outcome; bare?: Outcome }?];
const answers: Cell[] = [
  ["success, whole payload", "DONE", (f) => json(200, { data: payload(f, true, f.object) })],
  ["empty data", "UNKNOWN", () => json(200, { data: {} }), { bare: "NOT JUDGED" }],
  ["null data", "UNKNOWN", () => json(200, { data: null })],
  ["empty answer", "UNKNOWN", () => json(200, {})],
  [
    "null mutation",
    "UNKNOWN",
    (f) => json(200, { data: { [f.key]: null } }),
    { bare: "NOT JUDGED" },
  ],
  [
    "success false, no object",
    "REFUSED",
    (f) => json(200, { data: payload(f, false, undefined) }),
    { bare: "NOT JUDGED" },
  ],
  [
    "success false, null object",
    "REFUSED",
    (f) => json(200, { data: payload(f, false, null) }),
    { bare: "NOT JUDGED" },
  ],
  [
    "success false, object",
    "REFUSED",
    (f) => json(200, { data: payload(f, false, f.object) }),
    { bare: "NOT JUDGED" },
  ],
  [
    "success true, no object",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, true, undefined) }),
    { raw: "DONE" },
  ],
  [
    "success true, null object",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, true, null) }),
    { raw: "DONE" },
  ],
  [
    "success true, hollow object",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, true, {}) }),
    { raw: "DONE" },
  ],
  [
    "success true, object with empty fields",
    "UNKNOWN",
    (f) =>
      json(200, {
        data: payload(f, true, {
          ...f.object,
          ...Object.fromEntries(
            ["id", "identifier", "url"].filter((k) => k in f.object).map((k) => [k, ""]),
          ),
        }),
      }),
    { raw: "DONE" },
  ],
  [
    "success is not a boolean",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, "true", f.object) }),
    { bare: "NOT JUDGED" },
  ],
  [
    "success is missing",
    "UNKNOWN",
    (f) => json(200, { data: { [f.key]: { [f.name]: f.object } } }),
    { bare: "NOT JUDGED" },
  ],
  ["errors alone", "REFUSED", () => json(200, { errors: errors() })],
  ["errors, null data", "REFUSED", (f) => json(200, { data: null, errors: errors([f.key]) })],
  [
    "errors, null mutation",
    "REFUSED",
    (f) => json(200, { data: { [f.key]: null }, errors: errors([f.key]) }),
  ],
  [
    "errors, success false",
    "REFUSED",
    (f) => json(200, { data: payload(f, false, undefined), errors: errors([f.key]) }),
    { bare: "UNKNOWN" },
  ],
  [
    "errors, partial data",
    "UNKNOWN",
    (f) => json(200, { data: { [f.key]: { [f.name]: f.object } }, errors: errors() }),
  ],
  [
    "errors, success true",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, true, null), errors: errors([f.key, f.name]) }),
  ],
  [
    "errors inside the object, null data",
    "UNKNOWN",
    (f) => json(200, { data: null, errors: errors([f.key, f.name, "id"]) }),
  ],
  ["400 JSON", "REFUSED", () => json(400, { errors: errors() })],
  ["401 JSON", "REFUSED", () => json(401, { errors: [{ message: "Authentication required" }] })],
  ["400 with data", "UNKNOWN", (f) => json(400, { data: payload(f, true, f.object) })],
  ["400 not JSON", "REFUSED", () => html(400)],
  ["408 JSON", "UNKNOWN", () => json(408, { errors: errors() })],
  ["429 JSON", "REFUSED", () => json(429, { errors: errors() })],
  ["500 JSON", "UNKNOWN", () => json(500, { errors: errors() })],
  ["500 with data", "UNKNOWN", (f) => json(500, { data: payload(f, true, f.object) })],
  ["502 not JSON", "UNKNOWN", () => html(502)],
  ["200 not JSON", "UNKNOWN", () => html(200)],
  [
    "JSON ends early",
    "UNKNOWN",
    (f) => json(200, JSON.stringify({ data: payload(f, true, f.object) }).slice(0, -3)),
  ],
  [
    "body cut mid-JSON",
    "UNKNOWN",
    (f) => {
      const whole = JSON.stringify({ data: payload(f, true, f.object) });
      return {
        kind: "http",
        status: 200,
        type: "application/json",
        body: whole.slice(0, -9),
        claimed: whole.length,
      };
    },
  ],
  [
    "whole JSON, shorter than its length",
    "UNKNOWN",
    (f) => {
      const whole = JSON.stringify({ data: payload(f, true, f.object) });
      return {
        kind: "http",
        status: 200,
        type: "application/json",
        body: whole,
        claimed: whole.length + 9,
      };
    },
  ],
  [
    "whole JSON, no last chunk",
    "UNKNOWN",
    (f) => ({
      kind: "http",
      status: 200,
      type: "application/json",
      body: JSON.stringify({ data: payload(f, true, f.object) }),
      chunked: true,
    }),
  ],
  [
    "body stops and holds",
    "UNKNOWN",
    (f) => {
      const whole = JSON.stringify({ data: payload(f, true, f.object) });
      return {
        kind: "http",
        status: 200,
        type: "application/json",
        body: whole.slice(0, -9),
        claimed: whole.length,
        hold: true,
      };
    },
  ],
  ["closed before the request is read", "UNKNOWN", () => ({ kind: "closed" })],
  ["dropped after the request", "UNKNOWN", () => ({ kind: "drop" })],
  ["never answers", "UNKNOWN", () => ({ kind: "silent" })],
  ["nobody listens", "REFUSED", () => ({ kind: "gone" })],
  ["302", "UNKNOWN", () => ({ kind: "http", status: 302, type: "text/plain", body: "" })],
  ["307", "UNKNOWN", () => ({ kind: "http", status: 307, type: "text/plain", body: "" })],
];

const reference = {
  id: "issue-1",
  identifier: "ENG-1",
  title: "One",
  url: "https://linear.app/x/issue/ENG-1",
};
const state = { id: "state-2", name: "In Progress", type: "started" };
const moved = { ...reference, branchName: "ada/eng-1", state };
const page = (nodes: unknown[]) => ({ nodes, pageInfo: { hasNextPage: false, endCursor: null } });
const lookups: [string, unknown][] = [
  [
    "states(",
    { team: { states: page([{ id: "state-1", name: "Todo", type: "unstarted" }, state]) } },
  ],
  ["items:", { issue: { items: page([]) } }],
  ["teams(", { teams: page([{ id: "team-1", key: "ENG", name: "Eng", description: null }]) }],
  [
    "issue(",
    {
      issue: {
        ...moved,
        priority: 0,
        priorityLabel: "No priority",
        description: null,
        team: { id: "team-1", key: "ENG", name: "Eng" },
        assignee: null,
        project: null,
        parent: null,
      },
    },
  ],
];

type Row = {
  command: string;
  name: string;
  args: string[];
  field: Omit<Field, "asks">;
  raw?: boolean;
  bare?: boolean;
  // done is in the output of a change that was made.
  done: string;
  // only: the row has no other cells than its own answers.
  only?: boolean;
  answers?: Cell[];
  // says is what standard error says of the changes, by cell, a line each.
  says?: Record<string, string[]>;
};
const moveField = { key: "issueUpdate", name: "issue", object: moved };
const createField = { key: "issueCreate", name: "issue", object: reference };
const commentField = {
  key: "commentCreate",
  name: "comment",
  object: { id: "comment-1", url: "https://linear.app/x/issue/ENG-1#c" },
};
const raw = (query: string) => ["api", "graphql", "--allow-mutation", "--query", query];
const wrongState: Cell[] = [
  [
    "the issue is in another state",
    "UNKNOWN",
    (f) =>
      json(200, {
        data: payload(f, true, {
          ...moved,
          state: { id: "state-1", name: "Todo", type: "unstarted" },
        }),
      }),
  ],
  [
    "it is another issue",
    "UNKNOWN",
    (f) => json(200, { data: payload(f, true, { ...moved, id: "issue-2" }) }),
  ],
];
const rows: Row[] = [
  {
    command: "issue start",
    name: "issue start",
    args: ["issue", "start", "ENG-1"],
    field: moveField,
    done: "Started: ENG-1 - One",
    answers: wrongState,
  },
  {
    command: "issue start",
    name: "issue start --json",
    args: ["issue", "start", "ENG-1", "--json"],
    field: moveField,
    done: '"name":"In Progress"',
  },
  {
    command: "issue create",
    name: "issue create",
    args: ["issue", "create", "--title", "One"],
    field: createField,
    done: "Created: ENG-1 - One",
  },
  {
    command: "issue create",
    name: "issue create --json",
    args: ["issue", "create", "--title", "One", "--json"],
    field: createField,
    done: '"identifier":"ENG-1"',
  },
  {
    command: "issue comment",
    name: "issue comment",
    args: ["issue", "comment", "ENG-1", "--body", "Hi"],
    field: commentField,
    done: "Comment created: https://",
  },
  {
    command: "issue comment",
    name: "issue comment --json",
    args: ["issue", "comment", "ENG-1", "--body", "Hi", "--json"],
    field: commentField,
    done: '"id":"comment-1"',
  },
  {
    command: "api graphql",
    name: "api graphql, asks for success",
    args: raw('mutation { commentCreate(input: { body: "x" }) { success comment { id url } } }'),
    field: commentField,
    raw: true,
    done: '"success":true',
  },
  {
    command: "api graphql",
    name: "api graphql, does not ask",
    args: raw('mutation { sent: commentCreate(input: { body: "x" }) { comment { id url } } }'),
    field: { ...commentField, key: "sent" },
    raw: true,
    bare: true,
    done: "{",
  },
];

// Documents of several changes, and of fields that @skip leaves out. Each cell names what
// standard error says of the changes, and the shape of the answer is what is printed.
const archive = (key: string, more = "") => `${key}: issueArchive(id: "${key}") ${more}{ success }`;
const two = (a: unknown, b: unknown) => () => json(200, { data: { a, b } });
const yes = { success: true };
const no = { success: false };
const notJudged = (key: string) =>
  `${key}: answered; success was not asked for, so its outcome is not judged`;
// A document that asks for one change and not for its success, and Linear's refusal of it.
const blind = (
  field: string,
  args: string,
  selects: string,
  refusal: unknown,
): [string, string[], [string, Outcome, () => Reply, string[]][]] => [
  `${field} asks only for ${selects}`,
  raw(`mutation { ${field}(${args}) { ${selects} } }`),
  [
    [
      "refused, and nothing says so",
      "NOT JUDGED",
      () => json(200, { data: { [field]: refusal } }),
      [notJudged(field)],
    ],
  ],
];
const documents: [string, string[], [string, Outcome, () => Reply, string[]][]][] = [
  blind("issueCreate", 'input: { title: "x", teamId: "t" }', "issue { id identifier }", {
    issue: null,
  }),
  blind(
    "issueUpdate",
    'id: "ENG-1", input: { stateId: "s" }',
    "issue { id identifier state { name } }",
    { issue: { id: "issue-1", identifier: "ENG-1", state: { name: "Todo" } } },
  ),
  blind("issueDelete", 'id: "ENG-1"', "lastSyncId", { lastSyncId: 0 }),
  blind("issueArchive", 'id: "ENG-1"', "__typename", { __typename: "IssueArchivePayload" }),
  [
    "two changes",
    raw(`mutation { ${archive("a")} ${archive("b")} }`),
    [
      ["both made", "DONE", two(yes, yes), []],
      [
        "one made, one refused",
        "PARTLY",
        two({ ...yes, entity: { id: "made-1" } }, no),
        ["Changes: a made; b refused"],
      ],
      ["both refused", "REFUSED", two(no, no), ["Changes: a refused; b refused"]],
      ["one made, one null", "UNKNOWN", two(yes, null), ["Changes: a made; b unknown"]],
      [
        "one not said",
        "UNKNOWN",
        () => json(200, { data: { a: yes } }),
        ["Changes: a made; b unknown"],
      ],
      [
        "one made, one failed",
        "PARTLY",
        () => json(200, { data: { a: yes, b: null }, errors: errors(["b"]) }),
        ["Changes: a made; b refused"],
      ],
      [
        "the second failed, null data",
        "UNKNOWN",
        () => json(200, { data: null, errors: errors(["b"]) }),
        ["Changes: a unknown; b refused"],
      ],
      [
        "the document refused",
        "REFUSED",
        () => json(400, { errors: errors() }),
        ["Changes: a refused; b refused"],
      ],
    ],
  ],
  [
    "one of two skipped",
    [
      ...raw(`mutation($y: Boolean!) { ${archive("a")} ${archive("b", "@skip(if: $y) ")} }`),
      "--variables",
      '{"y":true}',
    ],
    [
      ["the other made", "DONE", () => json(200, { data: { a: yes } }), []],
      [
        "the other refused",
        "REFUSED",
        () => json(200, { data: { a: no } }),
        ["Changes: a refused"],
      ],
    ],
  ],
  [
    "one of two not included, by default",
    raw(
      `mutation($y: Boolean = false) { ${archive("a")} ... @include(if: $y) { ${archive("b")} } }`,
    ),
    [["the other made", "DONE", () => json(200, { data: { a: yes } }), []]],
  ],
  [
    "every field skipped",
    raw(`mutation { ${archive("a", "@skip(if: true) ")} }`),
    [
      [
        "empty data",
        "DONE",
        () => json(200, { data: {} }),
        ["Changes: none, @skip or @include left every field out"],
      ],
    ],
  ],
  [
    "skip that is off",
    raw(`mutation { ${archive("a", "@skip(if: false) ")} }`),
    [["empty data", "UNKNOWN", () => json(200, { data: {} }), ["Changes: a unknown"]]],
  ],
  [
    "aliases",
    raw('mutation { made: issueArchive(id: "1") { ok: success success: lastSyncId } }'),
    [
      ["made", "DONE", () => json(200, { data: { made: { ok: true, success: 7 } } }), []],
      [
        "refused",
        "REFUSED",
        () => json(200, { data: { made: { ok: false, success: 7 } } }),
        ["Changes: made refused"],
      ],
    ],
  ],
  [
    "success in a fragment",
    raw(
      'mutation { ...R } fragment R on Mutation { a: issueArchive(id: "1") { ...P } } fragment P on X { success }',
    ),
    [["refused", "REFUSED", () => json(200, { data: { a: no } }), ["Changes: a refused"]]],
  ],
  [
    "one of two does not ask",
    raw(`mutation { ${archive("a")} b: leaveOrganization { __typename } }`),
    [
      [
        "both answered",
        "NOT JUDGED",
        two(yes, { __typename: "X" }),
        ["Changes: a made", notJudged("b")],
      ],
      ["one null", "NOT JUDGED", two(yes, null), ["Changes: a made", notJudged("b")]],
      [
        "the judged one refused",
        "PARTLY",
        two(no, { __typename: "X" }),
        ["Changes: a refused", notJudged("b")],
      ],
      [
        "the judged one unknown",
        "UNKNOWN",
        two(null, { __typename: "X" }),
        ["Changes: a unknown", notJudged("b")],
      ],
      [
        "the other failed",
        "PARTLY",
        () => json(200, { data: { a: yes, b: null }, errors: errors(["b"]) }),
        ["Changes: a made; b refused"],
      ],
      [
        "an error inside the other",
        "UNKNOWN",
        () => json(200, { data: { a: yes, b: { x: null } }, errors: errors(["b", "x"]) }),
        ["Changes: a made", notJudged("b")],
      ],
    ],
  ],
  [
    "one of three does not ask",
    raw(`mutation { ${archive("a")} ${archive("b")} c: leaveOrganization { __typename } }`),
    [
      [
        "one made, one refused, one answered",
        "PARTLY",
        () => json(200, { data: { a: yes, b: no, c: { __typename: "X" } } }),
        ["Changes: a made; b refused", notJudged("c")],
      ],
    ],
  ],
];
for (const [name, args, cells] of documents)
  rows.push({
    command: "api graphql",
    name: `api graphql, ${name}`,
    args,
    field: { key: "a", name: "issue", object: {} },
    raw: true,
    only: true,
    done: "",
    says: Object.fromEntries(cells.map(([cell, , , says]) => [cell, says])),
    answers: cells.map(([cell, outcome, reply]) => [cell, outcome, reply]),
  });

type Seen = { connections: number; last: number; changes: string[]; answer?: Reply };

// serve answers lookups in full and the change (the mutation, or auth's check of a
// key) with reply. at is the connection the change comes on, once a run has shown it.
async function serve(
  row: { field: Omit<Field, "asks">; isChange: (q: string) => boolean },
  reply: (f: Field) => Reply,
  at: number,
  seen: Seen,
) {
  const sockets = new Set<Socket>();
  let server!: Server;
  const first = reply({ ...row.field, asks: true });
  server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    seen.connections += 1;
    if (first.kind === "closed" && seen.connections === at) return void socket.destroy();
    let text = "";
    socket.on("data", (part) => {
      text += part.toString("latin1");
      const head = text.indexOf("\r\n\r\n");
      const length = Number(/content-length: (\d+)/i.exec(text)?.[1] ?? 0);
      if (head < 0 || text.length < head + 4 + length) return;
      let query = "";
      try {
        query = JSON.parse(text.slice(head + 4)).query;
      } catch {}
      const send = (r: Extract<Reply, { kind: "http" }>) => {
        const body = Buffer.from(r.body);
        const size = r.chunked
          ? "Transfer-Encoding: chunked"
          : `Content-Length: ${r.claimed ?? body.length}`;
        socket.write(
          `HTTP/1.1 ${r.status} X\r\nContent-Type: ${r.type}\r\nLocation: /graphql\r\n${size}\r\nConnection: close\r\n\r\n`,
        );
        if (r.chunked) socket.write(`${body.length.toString(16)}\r\n`);
        socket.write(body);
        if (r.chunked) socket.write("\r\n");
        if (!r.hold) socket.end();
      };
      if (!row.isChange(query)) {
        const found = lookups.find(([word]) => query.includes(word));
        if (first.kind === "gone" && seen.connections === at - 1) server.close();
        send(json(200, { data: found?.[1] ?? {} }) as Extract<Reply, { kind: "http" }>);
        return;
      }
      seen.changes.push(query);
      seen.last = seen.connections;
      const r = reply({ ...row.field, asks: /\bsuccess\b/.test(query) });
      seen.answer = r;
      if (r.kind === "http") send(r);
      else if (r.kind === "drop") socket.destroy();
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  if (first.kind === "gone" && at === 1) await new Promise((done) => server.close(done));
  return {
    origin: `http://127.0.0.1:${port}`,
    stop: () => {
      for (const s of sockets) s.destroy();
      server.close();
    },
  };
}

type Ran = { code: number | null; out: string; err: string; ms: number; saved: boolean };
async function run(args: string[], origin: string, key?: string): Promise<Ran> {
  const home = mkdtempSync(join(scratch, "write-"));
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: home,
    LINEAR_PARITY_ORIGIN: origin,
    LINEAR_PARITY_STORAGE_ORIGIN: origin,
    LINEAR_PARITY_DEADLINE: String(deadline),
    ...(key ? { TERM: "xterm" } : { LINEAR_API_KEY: "synthetic" }),
  };
  const from = performance.now();
  let out = "";
  let typed = false;
  const child = Bun.spawn([binary, ...args], {
    cwd: home,
    env,
    ...(key
      ? {
          terminal: {
            cols: 100,
            rows: 30,
            data(terminal: { write(text: string): void }, part: Uint8Array) {
              out += new TextDecoder().decode(part);
              if (!typed && out.includes("Paste your API key")) {
                typed = true;
                setTimeout(() => terminal.write(`${key}\r`), 50);
              }
            },
          },
        }
      : { stdin: "ignore", stdout: "pipe", stderr: "pipe" }),
  } as Parameters<typeof Bun.spawn>[1]);
  const killer = setTimeout(() => child.kill("SIGKILL"), 5000);
  let err = "";
  if (!key)
    [out, err] = await Promise.all([
      new Response(child.stdout as ReadableStream).text(),
      new Response(child.stderr as ReadableStream).text(),
    ]);
  await child.exited;
  clearTimeout(killer);
  const ms = performance.now() - from;
  const saved = existsSync(join(home, ".config/linear/token"));
  rmSync(home, { recursive: true, force: true });
  return { code: child.exitCode, out, err, ms, saved };
}

const claims = /Started|State changed|Created|Comment created|Updated|Authenticated as/;
const doubt = /may or may not have been made/;
let green = 0;
let red = 0;
const failures: string[] = [];
const tally = new Map<string, number>();
function judge(cell: string, wrong: string[]) {
  if (wrong.length === 0) green += 1;
  else {
    red += 1;
    failures.push(`${cell}: ${wrong.join("; ")}`);
  }
}

// The commands that change something, as the program's own table says.
const listed = Bun.spawnSync([binary], { env: { LINEAR_PARITY_COMMANDS: "1" } })
  .stdout.toString()
  .trim()
  .split("\n");
const covered = new Set([...rows.map((r) => r.command), "auth"]);
judge("the command table", [
  ...listed.filter((c) => !covered.has(c)).map((c) => `"${c}" changes something and has no row`),
  ...[...covered].filter((c) => !listed.includes(c)).map((c) => `"${c}" is not in the table`),
]);

// printed is what the raw command owes: the data of a plain success, and all of any other
// answer, whenever JSON arrived whole.
function printed(r: Reply | undefined): unknown {
  if (r?.kind !== "http" || r.claimed || r.chunked || r.hold) return undefined;
  try {
    const all = JSON.parse(r.body);
    const plain = r.status >= 200 && r.status < 300 && all?.data && !all.errors;
    return plain ? all.data : all;
  } catch {
    return undefined;
  }
}

// unproved is every change that standard error calls made without a true success of its own
// in the answer. The documents ask for success as "success", or as "ok".
function unproved(err: string, r: Reply | undefined): string[] {
  let data: Record<string, { success?: unknown; ok?: unknown } | null> = {};
  try {
    data = JSON.parse(r?.kind === "http" ? r.body : "").data ?? {};
  } catch {}
  const told = /^Changes: (.*)$/m.exec(err)?.[1]?.split("; ") ?? [];
  return told
    .flatMap((said) => /^(\w+) made\b/.exec(said)?.[1] ?? [])
    .filter((key) => data[key]?.success !== true && data[key]?.ok !== true);
}

// The laws over the source. A claim is a text with a line that begins with what was done
// ("Updated", "Created"), or that says "... created:" or "... changed to". Only package
// claims may hold one, and its one function takes a Done. The other words let
// through say something else; "Authenticated" and "Logged in" are of auth, which changes
// nothing in Linear and has its own rows below. Test files are not
// shipped.
const source = resolve(flag("source") ?? join(import.meta.dir, "../ergo"));
const files = readdirSync(source, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".ergo") && !f.endsWith("_test.ergo"))
  .sort()
  .map((f) => ({ name: f, parts: parts(readFileSync(join(source, f), "utf8")) }));
const claim =
  /^\s*(?!(Authenticated|Logged in|Expected|Failed|Unexpected|Unrecognized)\b)([A-Z][a-z]+ed|Done|Made|Sent|Set)\b(?!\s*$)|\b(created|changed|updated|deleted|archived|uploaded|removed|moved|assigned|started)( to)?:|\bsuccessfully\b/m;

// parts splits a file into its code, without comments, and the texts in it.
function parts(text: string): { code: string; texts: string[] } {
  const texts: string[] = [];
  const code = text.replace(/"((?:[^"\\\n]|\\.)*)"|\/\/[^\n]*/g, (_, inside?: string) => {
    if (inside === undefined) return "";
    texts.push(inside.replaceAll("\\n", "\n").replaceAll('\\"', '"'));
    return '""';
  });
  return { code, texts };
}

if ("source".startsWith(only) || only === "") {
  const speaks = files.filter((f) => f.parts.texts.some((t) => claim.test(t)));
  judge("source | only package claims says that a change was made", [
    ...speaks
      .filter((f) => !f.name.startsWith("claims/"))
      .map((f) => `${f.name} says ${JSON.stringify(f.parts.texts.find((t) => claim.test(t)))}`),
    ...(speaks.some((f) => f.name.startsWith("claims/")) ? [] : ["no claim was found to check"]),
  ]);
  // The types of an answer and of its judge are private to exchange, and a Done or a Told
  // has no public constructor, so the compiler holds that. What is left is an exchange with
  // a server of one's own: only the entries open one, on the host's network, only the HTTP
  // provider and the memory one for tests use it, and what ships does not use the second.
  const users = files.filter((f) =>
    /\bexchange\.(New|Change|Raw)\b|\bhttp\.InMemory\b/.test(f.parts.code),
  );
  judge("source | only an answer of Linear is judged", [
    ...users
      .filter((f) =>
        f.name.startsWith("cmd/")
          ? /\bexchange\.(Change|Raw)\b|\bhttp\.InMemory\b/.test(f.parts.code)
          : !/^(graphqlhttp|memory)\//.test(f.name) ||
            (f.name.startsWith("graphqlhttp/") && /\bhttp\.InMemory\b/.test(f.parts.code)),
      )
      .map((f) => `${f.name} judges an answer of its own`),
    ...(users.length > 0 ? [] : ["no exchange was found to check"]),
    ...files
      .filter((f) => /^(cli|cmd|claims|graphqlhttp)\//.test(f.name))
      .filter((f) => /^import linearport\/memory$/m.test(f.parts.code))
      .map((f) => `${f.name} uses the memory provider`),
    ...files
      .filter(
        (f) =>
          !f.name.startsWith("exchange/") && /\b(Done(\[[^\]]*\]+)?|Told)\{/.test(f.parts.code),
      )
      .map((f) => `${f.name} makes an outcome by hand`),
  ]);
}

for (const row of rows) {
  if (!row.name.startsWith(only)) continue;
  const isChange = (q: string) => /^\s*mutation\b/.test(q);
  const cells = row.only ? row.answers! : [...answers, ...(row.answers ?? [])];
  let at = 1;
  for (const [name, usual, reply, other] of cells) {
    const judged = (row.raw && other?.raw) || usual;
    const want = row.bare ? (other?.bare ?? (judged === "DONE" ? "NOT JUDGED" : judged)) : judged;
    const fine = want === "DONE" || want === "NOT JUDGED";
    const seen: Seen = { connections: 0, last: 0, changes: [] };
    const fake = await serve({ field: row.field, isChange }, reply, at, seen);
    const r = await run(row.args, fake.origin);
    fake.stop();
    if (seen.last > 0 && want === "DONE") at = seen.last;
    tally.set(want, (tally.get(want) ?? 0) + 1);
    const wrong: string[] = [];
    if (r.code !== (fine ? 0 : 1)) wrong.push(`exit ${r.code}`);
    if (row.raw) {
      const owed = printed(seen.answer);
      const got = r.out.trim();
      if (owed === undefined ? got !== "" : got !== JSON.stringify(owed) && !same(got, owed))
        wrong.push(`does not print Linear's answer: ${JSON.stringify(got.slice(0, 60))}`);
      for (const key of unproved(r.err, seen.answer))
        wrong.push(`says that ${key} was made, which the answer does not prove`);
    } else if (want !== "DONE" && r.out !== "")
      wrong.push(`claims ${JSON.stringify(r.out.trim().slice(0, 60))}`);
    const says = row.says?.[name] ?? (want === "NOT JUDGED" ? [notJudged(row.field.key)] : []);
    if (fine) {
      if (want === "DONE" && !r.out.includes(row.done)) wrong.push("does not say what changed");
      if (r.err !== says.map((line) => `${line}\n`).join(""))
        wrong.push(`tells ${JSON.stringify(r.err.slice(0, 120))}`);
    } else {
      if (claims.test(r.err)) wrong.push("claims a change on standard error");
      if (r.err.trim() === "") wrong.push("says nothing");
      if (
        doubt.test(r.err) !== (want === "UNKNOWN") ||
        /not retried/.test(r.err) !== (want === "UNKNOWN") ||
        /Do not send (the document|it) again as it is/.test(r.err) !== (want === "PARTLY")
      )
        wrong.push(`is not told as ${want}`);
      for (const line of says)
        if (!r.err.split("\n").includes(line)) wrong.push(`does not say "${line}"`);
    }
    if (seen.changes.length > 1) wrong.push(`sent ${seen.changes.length} times`);
    if (!row.raw && seen.changes.some((q) => !/\bsuccess\b/.test(q)))
      wrong.push("does not ask for success");
    if (row.raw && seen.changes.some((q) => !row.args.includes(q)))
      wrong.push("does not send the document as it is");
    if (r.ms > deadline + 2500) wrong.push(`took ${Math.round(r.ms)} ms`);
    judge(`${row.name} | ${name} | ${want}`, wrong);
  }
}

function same(text: string, value: unknown): boolean {
  try {
    return Bun.deepEquals(JSON.parse(text), value);
  } catch {
    return false;
  }
}

// auth writes the key only once Linear answered whose it is. It asks and changes
// nothing in Linear, so whatever else comes back is a REFUSED: no key is kept.
const viewer = {
  id: "user-1",
  name: "Ada",
  email: "ada@example.com",
  admin: false,
  statusEmoji: null,
  statusLabel: null,
};
for (const [name, , reply] of answers) {
  if (!"auth".startsWith(only)) break;
  if (name.startsWith("success") && name !== "success, whole payload") continue;
  const make = (f: Field) => {
    if (name === "success, whole payload") return json(200, { data: { viewer } });
    return reply({ ...f, asks: false });
  };
  const want: Outcome = name === "success, whole payload" ? "DONE" : "REFUSED";
  const seen: Seen = { connections: 0, last: 0, changes: [] };
  const fake = await serve(
    { field: { key: "viewer", name: "id", object: {} }, isChange: (q) => q.includes("viewer") },
    make,
    1,
    seen,
  );
  const r = await run(["auth"], fake.origin, "lin_synthetic");
  fake.stop();
  tally.set(want, (tally.get(want) ?? 0) + 1);
  const wrong: string[] = [];
  if (r.code !== (want === "DONE" ? 0 : 1)) wrong.push(`exit ${r.code}`);
  if (r.saved !== (want === "DONE"))
    wrong.push(r.saved ? "keeps the key" : "does not keep the key");
  if (claims.test(r.out) !== (want === "DONE")) wrong.push("claims what is not so");
  if (r.out.includes("lin_synthetic")) wrong.push("shows the key");
  if (r.ms > deadline + 2500) wrong.push(`took ${Math.round(r.ms)} ms`);
  judge(`auth | ${name} | ${want}`, wrong);
}

// A silent server ends a command that only reads as well.
for (const args of [
  ["team", "list"],
  ["issue", "list"],
  ["file", "download", "https://uploads.linear.app/a/b/c.png"],
]) {
  const seen: Seen = { connections: 0, last: 0, changes: [] };
  const fake = await serve(
    { field: { key: "x", name: "x", object: {} }, isChange: () => true },
    () => ({ kind: "silent" }),
    1,
    seen,
  );
  const r = await run(args, fake.origin);
  fake.stop();
  const wrong: string[] = [];
  if (r.code !== 1 || !/timed out/.test(r.err) || doubt.test(r.err))
    wrong.push(`exit ${r.code}, ${JSON.stringify(r.err.slice(0, 80))}`);
  if (r.ms > deadline + 2500) wrong.push(`took ${Math.round(r.ms)} ms`);
  judge(`${args.slice(0, 2).join(" ")} | never answers`, wrong);
}

for (const f of failures) console.log(`RED ${f}`);
const want = [...tally].map(([k, n]) => `${n} ${k}`).join(", ");
console.log(
  `write matrix: ${rows.length + 1} rows (${covered.size} commands) x up to ${answers.length} answers = ${green + red} cells (${want}): ${green} green, ${red} red`,
);
process.exit(red === 0 ? 0 : 1);
