// The measured commands and their fixed inputs. Nothing here reads a clock or a network, so
// each command prints the same bytes on every machine (bench/commands.md has their digests).
import { type Answer, fakeLinear } from "../parity/fake-linear";
import { world } from "../parity/world";

const uuid = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

/** 50 issues, 50 to a page as the port asks for; ENG-123 has a long text, comments and relations. */
export function benchWorld() {
  const w = world(1);
  w.pageSize = 50;
  const first = w.issues[0]!;
  w.issues = Array.from({ length: 50 }, (_, i) => ({
    ...first,
    id: uuid(1000 + i),
    identifier: `ENG-${123 + i}`,
    title: `Route packet ${i} through the relay`,
    url: `https://linear.app/issue/ENG-${123 + i}`,
    branchName: `eng-${123 + i}-route-packet-${i}`,
    description: "A short text.",
    state: w.states[i % 2]!,
    parent: null,
  }));
  const issue = w.issues[0]!;
  for (const child of w.issues.slice(1, 21)) child.parent = issue;
  const line =
    'The relay drops "late" packets\\ in café mode, see [log](https://example.invalid/log).\n';
  issue.description = line.repeat(700);
  w.comments = Array.from({ length: 50 }, (_, i) => ({
    id: uuid(2000 + i),
    body: line.repeat(5),
    createdAt: "2026-01-01T00:00:00.000Z",
    url: `https://linear.app/comment/${i}`,
    user: w.user,
  }));
  w.relations = w.issues.slice(1, 11).map((relatedIssue, i) => ({
    id: uuid(3000 + i),
    type: "blocks",
    issue,
    relatedIssue,
  }));
  return w;
}

/** One answer of 1 MB: rows of ids, titles, numbers, and a text with escapes. */
export function megabyte(): Answer {
  const row = (n: number) =>
    `{"id":"${uuid(n)}","title":"A title of an issue","n":${n}, "body":"line\\nmore \\"text\\" caf\u00e9"}`;
  const rows: string[] = [];
  for (let size = 0; size < 1_000_000; size += rows.at(-1)!.length + 1) rows.push(row(rows.length));
  return {
    status: 200,
    type: "application/json",
    body: `{"data": {"nodes": [${rows.join(",")}]}}`,
  };
}

/** Another answer of 1 MB, with no escape in it: rows of short texts only. */
export function plainMegabyte(): Answer {
  const row = (n: number) =>
    `{"id":"${uuid(n)}","identifier":"ENG-${n}","title":"Payload record number ${n} for a scan",` +
    `"priority":${n % 5},"state":"In Progress"}`;
  const rows: string[] = [];
  for (let size = 0; size < 1 << 20; size += rows.at(-1)!.length + 1) rows.push(row(rows.length));
  return {
    status: 200,
    type: "application/json",
    body: `{"data":{"nodes":[${rows.join(",")}]}}`,
  };
}

type Server = "world" | "megabyte" | "plain";
export type Command = { name: string; args: string[]; exit: number; server: Server };
export const commands: Command[] = [
  { name: "version", args: ["--version"], exit: 0, server: "world" },
  { name: "help", args: ["--help"], exit: 0, server: "world" },
  { name: "issue-view-help", args: ["issue", "view", "--help"], exit: 0, server: "world" },
  {
    name: "issue-list",
    args: ["issue", "list", "--limit", "50", "--json"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-list-text",
    args: ["issue", "list", "--limit", "50"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-view-text",
    args: ["issue", "view", "ENG-123", "--comments", "--children", "--relations"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-view",
    args: ["issue", "view", "ENG-123", "--comments", "--children", "--relations", "--json"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-create",
    args: ["issue", "create", "--team", "ENG", "--title", "A new issue", "--json"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-comment",
    args: ["issue", "comment", "ENG-123", "--body", "Ready", "--json"],
    exit: 0,
    server: "world",
  },
  {
    name: "issue-start-dry",
    args: ["issue", "start", "ENG-123", "--dry-run"],
    exit: 0,
    server: "world",
  },
  {
    name: "api-graphql",
    args: ["api", "graphql", "--query", "query { viewer { id } }"],
    exit: 0,
    server: "megabyte",
  },
  {
    name: "api-graphql-plain",
    args: ["api", "graphql", "--query", "query { viewer { id } }"],
    exit: 0,
    server: "plain",
  },
  { name: "team-list", args: ["team", "list"], exit: 0, server: "world" },
  { name: "project-list", args: ["project", "list", "--json"], exit: 0, server: "world" },
  { name: "unknown", args: ["isue", "list"], exit: 1, server: "world" },
];

/** The offline fake Linear for one command, new, so an earlier command left nothing in it. */
export const serve = (kind: Server) =>
  kind === "world"
    ? fakeLinear(benchWorld())
    : fakeLinear(world(1), "none", 0, undefined, kind === "plain" ? plainMegabyte() : megabyte());

/** The whole environment of a command in the directory cwd. */
export function environment(fake: ReturnType<typeof serve>, cwd: string) {
  return {
    PATH: "/usr/bin:/bin",
    HOME: cwd,
    LINEAR_PARITY_ORIGIN: fake.origin,
    LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
    LINEAR_API_KEY: "pilot-test-token",
    NO_COLOR: "1",
    TZ: "UTC",
  };
}
