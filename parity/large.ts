// Peak memory and time of one 50 MB answer, for the port and the original, which run one
// at a time against an offline fake. Prints MEASURE.md's table; fails when the port needs
// more memory than the original. Usage: bun parity/large.ts [--binary=<parity entry>]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { original } from "./original";

const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-measure");
mkdirSync(scratch, { recursive: true });
const given = process.argv.find((a) => a.startsWith("--binary="))?.slice(9);
const port = resolve(given ?? join(import.meta.dir, "../bin/linear-ergo-parity"));
const theirs = original(scratch);
const size = 50_000_000;
const row = '{"id":"00000000-0000-4000-8000-000000000010","title":"A title of an issue","n":12}';
const count = Math.floor(size / row.length);
const answers: [string, string][] = [
  ["one string", `{"data":{"a":"${"x".repeat(size)}"}}`],
  [
    `${count.toLocaleString("en-US")} rows`,
    `{"data":{"nodes":[${Array(count).fill(row).join(",")}]}}`,
  ],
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
function run(binary: string): Promise<Ran> {
  const dir = mkdtempSync(join(scratch, "large-"));
  const child = spawn(
    "/usr/bin/time",
    ["-l", binary, "api", "graphql", "--query", "query { viewer { id } }"],
    {
      cwd: dir,
      env: {
        PATH: "/usr/bin:/bin",
        HOME: dir,
        LINEAR_API_KEY: "synthetic",
        LINEAR_PARITY_ORIGIN: server.url.origin,
        LINEAR_PARITY_STORAGE_ORIGIN: server.url.origin,
      },
    },
  );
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

Peak memory and wall time of \`api graphql\` printing one 50 MB answer from the offline fake
(\`bun parity/large.ts\`: median of 3 runs, one program at a time, both printing the same bytes).
The port reads the answer as it arrives and keeps its compact text once, without decoding it, so its
lead over the original holds for large answers too. A command that decodes its answer, as
\`issue list\` does, holds the text and its rows as well.
`);
console.log("| 50 MB answer | Port, peak | Original, peak | Port, time | Original, time |");
console.log("| --- | --- | --- | --- | --- |");
for (const [name, text] of answers) {
  body = text;
  const runs: Record<string, Ran[]> = { port: [], theirs: [] };
  for (let i = 0; i < 3; i++) {
    runs.port!.push(await run(port));
    runs.theirs!.push(await run(theirs));
  }
  if (new Set([...runs.port!, ...runs.theirs!].map((r) => r.hash)).size !== 1)
    throw new Error(`${name}: the two print different bytes`);
  const peak = (who: string) => Math.round(middle(runs[who]!.map((r) => r.peak)));
  const time = (who: string) => middle(runs[who]!.map((r) => r.seconds)).toFixed(2);
  worse ||= peak("port") > peak("theirs");
  console.log(
    `| ${name} | ${peak("port")} MB | ${peak("theirs")} MB | ${time("port")} s | ${time("theirs")} s |`,
  );
}
await server.stop(true);
process.exit(worse ? 1 : 0);
