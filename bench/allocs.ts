// Counts heap allocations and bytes of each measured command on the Go route: the module that
// ergo writes with --go-text, with one hook at its exit that prints the runtime's own counts.
//   bun bench/allocs.ts [--root=CHECKOUT] [--json] [--profile=DIR]
// --profile also keeps DIR/NAME.mem (every allocation, for `go tool pprof`) and DIR/program.
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ergo } from "../scripts/compile";
import { commands, serve } from "./commands";

const root = resolve(
  process.argv.find((a) => a.startsWith("--root="))?.slice(7) ?? join(import.meta.dir, ".."),
);
const profile = process.argv.find((a) => a.startsWith("--profile="))?.slice(10);
const scratch = mkdtempSync(join(tmpdir(), "linear-allocs-"));
const source = join(scratch, "source");
const program = join(scratch, "program");
function must(command: string, args: string[], cwd: string) {
  const done = spawnSync(command, args, { cwd, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${done.stderr}`);
}
must(
  ergo(),
  ["build", "--go-text", source, "-o", join(scratch, "unused"), "ergo/cmd/linear-parity"],
  root,
);
const exit = join(source, "ergo/runtime/v1/exit.go");
const before = readFileSync(exit, "utf8");
const hook = "os.Exit(mainStatus(body))";
if (!before.includes(hook)) throw new Error("the runtime's exit is not where it was");
writeFileSync(
  exit,
  before.replace(hook, "status := mainStatus(body)\n\tbenchCounts()\n\tos.Exit(status)"),
);
writeFileSync(
  join(source, "ergo/runtime/v1/bench_counts.go"),
  `package v1

import (
	"fmt"
	"os"
	"runtime"
	"runtime/pprof"
)

func init() {
	if os.Getenv("LINEAR_BENCH_PROFILE") != "" {
		runtime.MemProfileRate = 1
	} else {
		runtime.MemProfileRate = 0
	}
}

func benchCounts() {
	if name := os.Getenv("LINEAR_BENCH_PROFILE"); name != "" {
		if out, err := os.Create(name); err == nil {
			_ = pprof.Lookup("allocs").WriteTo(out, 0)
			_ = out.Close()
		}
		return
	}
	var now runtime.MemStats
	runtime.ReadMemStats(&now)
	if name := os.Getenv("LINEAR_BENCH_ALLOCS"); name != "" {
		_ = os.WriteFile(name, []byte(fmt.Sprintf("%d %d", now.Mallocs, now.TotalAlloc)), 0o600)
	}
}
`,
);
// The text names each codec's functions in a package variable. A function of a provider outside
// std names its variable again, which plain Go calls an initialization cycle (the compiler's own
// build does not): set those variables in an init.
const main = join(source, "main.go");
const text = readFileSync(main, "utf8");
const set = text.replace(
  /^var (ergo__Witness_\d+) = (struct \{\n[\s\S]*?\n\})(\{[\s\S]*?\n\}(?:, .*\})?)$/gm,
  (_, name: string, type: string, value: string) =>
    `var ${name} ${type}\n\nfunc init() {\n${name} = ${type}${value}\n}`,
);
writeFileSync(main, set);
must("go", ["build", "-ldflags=-w", "-o", program, "."], source);
if (profile) {
  mkdirSync(resolve(profile), { recursive: true });
  copyFileSync(program, join(resolve(profile), "program"));
}
const counts: Record<string, { allocs: number; bytes: number }> = {};
for (const command of commands) {
  const fake = serve(command.server);
  const file = join(scratch, "counts");
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: scratch,
    LINEAR_PARITY_ORIGIN: fake.origin,
    LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
    LINEAR_API_KEY: "pilot-test-token",
    LINEAR_BENCH_ALLOCS: file,
    NO_COLOR: "1",
  };
  const run = async (more: Record<string, string>) => {
    const child = Bun.spawn([program, ...command.args], {
      cwd: scratch,
      env: { ...env, ...more },
      stdout: "ignore",
      stderr: "ignore",
    });
    if ((await child.exited) !== command.exit) throw new Error(`${command.name}: exit`);
  };
  await run({});
  const [allocs, bytes] = readFileSync(file, "utf8").split(" ").map(Number);
  counts[command.name] = { allocs: allocs!, bytes: bytes! };
  if (profile) await run({ LINEAR_BENCH_PROFILE: join(resolve(profile), `${command.name}.mem`) });
  await fake.close();
}
rmSync(scratch, { recursive: true });
if (process.argv.includes("--json")) console.log(JSON.stringify(counts, null, 1));
else console.table(counts);
