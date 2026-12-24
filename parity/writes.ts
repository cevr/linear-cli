// The write matrix: every command that changes something, against every kind of answer
// a server can give. A change is told in one of three ways, and each cell says which:
//
//   DONE     exit 0, and what changed: only when the answer proves it
//   REFUSED  exit 1, nothing claimed: Linear said no, or the request never left
//   UNKNOWN  exit 1, says the change may or may not have been made and was not retried
//
// The commands come from the program's own table: one that changes something and has no
// row here fails. Usage: bun parity/writes.ts --binary=<parity entry>
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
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

type Outcome = "DONE" | "REFUSED" | "UNKNOWN";
type Reply =
  | { kind: "http"; status: number; type: string; body: string; claimed?: number; hold?: boolean }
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
// or absent object is still what Linear answered.
const answers: [string, Outcome, (f: Field) => Reply, { raw?: Outcome }?][] = [
  ["success, whole payload", "DONE", (f) => json(200, { data: payload(f, true, f.object) })],
  ["empty data", "UNKNOWN", () => json(200, { data: {} })],
  ["null data", "UNKNOWN", () => json(200, { data: null })],
  ["empty answer", "UNKNOWN", () => json(200, {})],
  ["null mutation", "UNKNOWN", (f) => json(200, { data: { [f.key]: null } })],
  ["success false, no object", "REFUSED", (f) => json(200, { data: payload(f, false, undefined) })],
  ["success false, null object", "REFUSED", (f) => json(200, { data: payload(f, false, null) })],
  ["success false, object", "REFUSED", (f) => json(200, { data: payload(f, false, f.object) })],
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
  ["success is not a boolean", "UNKNOWN", (f) => json(200, { data: payload(f, "true", f.object) })],
  [
    "success is missing",
    "UNKNOWN",
    (f) => json(200, { data: { [f.key]: { [f.name]: f.object } } }),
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
  // done is in the output of a change that was made; ours is never in it.
  done: string;
  never?: string;
  cells?: Record<string, Outcome>;
  answers?: typeof answers;
};
const moveField = { key: "issueUpdate", name: "issue", object: moved };
const createField = { key: "issueCreate", name: "issue", object: reference };
const commentField = {
  key: "commentCreate",
  name: "comment",
  object: { id: "comment-1", url: "https://linear.app/x/issue/ENG-1#c" },
};
const raw = (query: string) => ["api", "graphql", "--allow-mutation", "--query", query];
const wrongState: [string, Outcome, (f: Field) => Reply][] = [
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
    args: raw('mutation { made: commentCreate(input: { body: "x" }) { comment { id url } } }'),
    field: { ...commentField, key: "made" },
    raw: true,
    done: "{",
    never: "success",
  },
];

// A mutation of two fields, and one whose payload has no "success" in Linear's schema.
const several: [string, Outcome, () => Reply][] = [
  ["both made", "DONE", () => json(200, { data: { a: { success: true }, b: { success: true } } })],
  [
    "one refused",
    "UNKNOWN",
    () => json(200, { data: { a: { success: true }, b: { success: false } } }),
  ],
  [
    "both refused",
    "REFUSED",
    () => json(200, { data: { a: { success: false }, b: { success: false } } }),
  ],
  [
    "the second failed, null data",
    "UNKNOWN",
    () => json(200, { data: null, errors: errors(["b"]) }),
  ],
  ["one not said", "UNKNOWN", () => json(200, { data: { a: { success: true } } })],
];
rows.push({
  command: "api graphql",
  name: "api graphql, two changes",
  args: raw(
    'mutation { a: issueArchive(id: "1") { success } b: issueArchive(id: "2") { success } }',
  ),
  field: { key: "a", name: "issue", object: {} },
  raw: true,
  done: '"b":{"success":true}',
  answers: several,
  cells: {},
});
const without: [string, Outcome, () => Reply][] = [
  ["a payload", "DONE", () => json(200, { data: { leaveOrganization: { __typename: "X" } } })],
  ["null payload", "UNKNOWN", () => json(200, { data: { leaveOrganization: null } })],
];
rows.push({
  command: "api graphql",
  name: "api graphql, no success to ask for",
  args: raw("mutation { leaveOrganization { __typename } }"),
  field: { key: "leaveOrganization", name: "x", object: {} },
  raw: true,
  done: '"__typename":"X"',
  answers: without,
  cells: {},
});

type Seen = { connections: number; last: number; changes: string[] };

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
        socket.write(
          `HTTP/1.1 ${r.status} X\r\nContent-Type: ${r.type}\r\nLocation: /graphql\r\nContent-Length: ${r.claimed ?? body.length}\r\nConnection: close\r\n\r\n`,
        );
        socket.write(body);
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

for (const row of rows) {
  if (!row.name.startsWith(only)) continue;
  const isChange = (q: string) => /^\s*mutation\b/.test(q);
  const cells = row.cells ? row.answers! : [...answers, ...(row.answers ?? [])];
  let at = 1;
  for (const [name, usual, reply, other] of cells) {
    const want = (row.raw && (other as { raw?: Outcome } | undefined)?.raw) || usual;
    const seen: Seen = { connections: 0, last: 0, changes: [] };
    const fake = await serve(
      { field: row.field, isChange },
      reply as (f: Field) => Reply,
      at,
      seen,
    );
    const r = await run(row.args, fake.origin);
    fake.stop();
    if (seen.last > 0 && want === "DONE") at = seen.last;
    tally.set(want, (tally.get(want) ?? 0) + 1);
    const wrong: string[] = [];
    if (r.code !== (want === "DONE" ? 0 : 1)) wrong.push(`exit ${r.code}`);
    if (want === "DONE") {
      if (!r.out.includes(row.done) || r.err !== "") wrong.push("does not say what changed");
      if (row.never && r.out.includes(row.never))
        wrong.push(`prints ${row.never}, which nobody asked for`);
    } else {
      if (r.out !== "" || claims.test(r.err))
        wrong.push(`claims ${JSON.stringify(r.out.trim().slice(0, 60))}`);
      if (r.err.trim() === "") wrong.push("says nothing");
      if (
        doubt.test(r.err) !== (want === "UNKNOWN") ||
        /not retried/.test(r.err) !== (want === "UNKNOWN")
      )
        wrong.push(`is not told as ${want}`);
    }
    if (seen.changes.length > 1) wrong.push(`sent ${seen.changes.length} times`);
    if (row.cells === undefined && seen.changes.some((q) => !/\bsuccess\b/.test(q)))
      wrong.push("does not ask for success");
    if (r.ms > deadline + 2500) wrong.push(`took ${Math.round(r.ms)} ms`);
    judge(`${row.name} | ${name} | ${want}`, wrong);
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
