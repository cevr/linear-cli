// Peak memory and time of one 50 MB answer, for the port and the original, which run one
// at a time against an offline fake. Prints MEASURE.md's table; fails when the port needs
// more memory than the original for `api graphql` (`issue view` is GAPS.md 11). Usage: bun parity/large.ts [--binary=<parity entry>]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fakeLinear } from "./fake-linear";
import { original } from "./original";
import { world } from "./world";

const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-measure");
mkdirSync(scratch, { recursive: true });
const given = process.argv.find((a) => a.startsWith("--binary="))?.slice(9);
const port = resolve(given ?? join(import.meta.dir, "../bin/linear-ergo-parity"));
const theirs = original(scratch);
const size = 50_000_000;
const row = '{"id":"00000000-0000-4000-8000-000000000010","title":"A title of an issue","n":12}';
const count = Math.floor(size / row.length);
const raw = ["api", "graphql", "--query", "query { viewer { id } }"];
const typed = world(1);
typed.issues.find((i) => i.identifier === "ENG-123")!.description = "x".repeat(size);
const linear = fakeLinear(typed);
const answers: [string, string, string[]][] = [
  ["`api graphql`, one string", `{"data":{"a":"${"x".repeat(size)}"}}`, raw],
  [
    `\`api graphql\`, ${count.toLocaleString("en-US")} rows`,
    `{"data":{"nodes":[${Array(count).fill(row).join(",")}]}}`,
    raw,
  ],
  ["`issue view`, one description", "", ["issue", "view", "ENG-123", "--json"]],
];
let body = "";
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    await request.text();
    return new Response(body, { headers: { "content-type": "application/json" } });
  },
});
type Ran = { bytes: number; peak: number; seconds: number; hash: string };
function run(binary: string, args: string[], origin: string): Promise<Ran> {
  const dir = mkdtempSync(join(scratch, "large-"));
  const child = spawn("/usr/bin/time", ["-l", binary, ...args], {
    cwd: dir,
    env: {
      PATH: "/usr/bin:/bin",
      HOME: dir,
      LINEAR_API_KEY: "pilot-test-token",
      LINEAR_PARITY_ORIGIN: origin,
      LINEAR_PARITY_STORAGE_ORIGIN: server.url.origin,
    },
  });
  const hash = new Bun.CryptoHasher("sha256");
  let bytes = 0;
  let err = "";
  child.stdout.on("data", (d: Buffer) => {
    bytes += d.length;
    hash.update(d);
  });
  child.stderr.on("data", (d: Buffer) => (err += d));
  const { promise, resolve: done, reject } = Promise.withResolvers<Ran>();
  child.on("close", (code) => {
    rmSync(dir, { recursive: true, force: true });
    if (code !== 0) return reject(new Error(`${binary} exited ${code}: ${err.slice(0, 300)}`));
    done({
      bytes,
      peak: Number(/(\d+)\s+maximum resident/.exec(err)?.[1]) / 1e6,
      seconds: Number(/([\d.]+) real/.exec(err)?.[1]),
      hash: hash.digest("hex"),
    });
  });
  return promise;
}
const middle = (all: number[]) => all.toSorted((a, b) => a - b)[Math.floor(all.length / 2)]!;
let worse = false;
console.log(`## A 50 MB answer

Peak memory and wall time of a command that prints one 50 MB answer from the offline fake
(\`bun parity/large.ts\`: median of 3 runs, one program at a time, both printing the same bytes).
\`api graphql\` reads the answer as it arrives and keeps its compact text once, without decoding it, so
the port needs less memory than the original for large answers too. A command that decodes its
answer, as \`issue view\` does, holds the text and its value together: there the port's memory
advantage holds for small answers only, until \`json.DecodeStream\` reads a long string in linear time
(\`GAPS.md\` 11).
`);
console.log("| 50 MB answer | Port, peak | Original, peak | Port, time | Original, time |");
console.log("| --- | --- | --- | --- | --- |");
for (const [name, text, args] of answers) {
  const origin = text ? server.url.origin : linear.origin;
  body = text;
  const runs: Record<string, Ran[]> = { port: [], theirs: [] };
  for (let i = 0; i < 3; i++) {
    runs.port!.push(await run(port, args, origin));
    runs.theirs!.push(await run(theirs, args, origin));
  }
  if (new Set([...runs.port!, ...runs.theirs!].map((r) => r.hash)).size !== 1)
    throw new Error(`${name}: the two print different bytes`);
  const peak = (who: string) => Math.round(middle(runs[who]!.map((r) => r.peak)));
  const time = (who: string) => middle(runs[who]!.map((r) => r.seconds)).toFixed(2);
  worse ||= args === raw && peak("port") > peak("theirs");
  console.log(
    `| ${name} | ${peak("port")} MB | ${peak("theirs")} MB | ${time("port")} s | ${time("theirs")} s |`,
  );
}
await server.stop(true);
await linear.close();
process.exit(worse ? 1 : 0);
