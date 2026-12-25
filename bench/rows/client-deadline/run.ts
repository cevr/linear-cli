// Runs the row on both routes against two loopback servers: one accepts and never answers, one sends
// the head and half the body, then holds. A client that keeps its limit of 5 s ends with exit 1;
// one that does not is killed after 20 s. Exit 1 when any run had to be killed.
//   ERGO=PATH ERGO_STD=PATH bun bench/rows/client-deadline/run.ts
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { ergo } from "../../../scripts/compile";

const scratch = mkdtempSync(join(tmpdir(), "client-deadline-"));
const half =
  'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 20\r\n\r\n{"data":{';
let killed = 0;
for (const [route, compiler] of [
  ["native", process.env.ERGO_NATIVE ?? join(dirname(ergo()), "ergo-self")],
  ["go", ergo()],
] as const) {
  const program = join(scratch, route);
  const built = spawnSync(compiler, ["build", "-o", program, "client-deadline"], {
    cwd: dirname(import.meta.dir),
    encoding: "utf8",
  });
  if (built.status !== 0) throw new Error(built.stderr);
  for (const [name, answer] of [
    ["never answers", ""],
    ["stops mid-body", half],
  ] as const)
    for (const limit of ["after", "limits"]) {
      const sockets = new Set<Socket>();
      const server = createServer((socket) => {
        sockets.add(socket);
        socket.on("error", () => {});
        socket.once("data", () => answer && socket.write(answer));
      });
      await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const from = performance.now();
      const child = spawn(program, [origin, limit], { stdio: ["ignore", "inherit", "pipe"] });
      let said = "";
      child.stderr.on("data", (part) => (said += part));
      const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
      const code = await new Promise<number | null>((done) => child.on("close", done));
      clearTimeout(timer);
      if (code === null) killed++;
      const how = code === null ? "KILLED" : `exit ${code}`;
      const seconds = ((performance.now() - from) / 1000).toFixed(1);
      console.log(`${route} | ${name} | ${limit} | ${how} after ${seconds} s | ${said.trim()}`);
      for (const socket of sockets) socket.destroy();
      server.close();
    }
}
rmSync(scratch, { recursive: true });
process.exit(killed > 0 ? 1 : 0);
