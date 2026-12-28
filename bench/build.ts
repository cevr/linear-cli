// Builds the offline entry of a checkout for the bench: PATH, and beside it what counts its
// allocations: PATH.counted on the Go route (the same program with a hook at its exit),
// PATH.heap on the native one (a library that reads the runtime's own counters, heap.c).
//   bun bench/build.ts PATH [--root=CHECKOUT] [--route=go|native]
// ERGO names the compiler, as for scripts/build.ts. The native route needs ergo-self beside it,
// and the runtime's headers of a source checkout.
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { ergo } from "../scripts/compile";

const entry = "ergo/cmd/linear-parity";
export type Route = "go" | "native";
export const routes: readonly Route[] = ["go", "native"];

function must(command: string, args: string[], cwd: string, env?: Record<string, string>) {
  const done = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  if (done.status !== 0)
    throw new Error(`${command} ${args.join(" ")}: ${done.stdout.slice(0, 2000)}${done.stderr}`);
}

/** The commit of the Ergo that builds: its checkout's, or the pin when it has none. */
export function toolchain(): string {
  const at = spawnSync("git", ["-C", dirname(dirname(ergo())), "rev-parse", "HEAD"], {
    encoding: "utf8",
  });
  if (at.status === 0) return at.stdout.trim().slice(0, 10);
  const pin = readFileSync(join(import.meta.dir, "../ergo-toolchain.json"), "utf8");
  return (JSON.parse(pin) as { ergo: string }).ergo.slice(0, 10);
}

/** A new folder under `under` whose path is of 10 folders and 120 bytes, wherever `under` is. */
export function padded(under: string, name: string): string {
  let folder = join(realpathSync(under), name);
  while (folder.split("/").length < 10) folder = join(folder, "p");
  folder = join(folder, "p".repeat(Math.max(1, 120 - folder.length - 1)));
  mkdirSync(folder, { recursive: true });
  return folder;
}

/** The module that ergo writes with --go-text, with one hook at its exit that prints the counts. */
function counted(root: string, out: string, env: Record<string, string>) {
  const scratch = mkdtempSync(join(tmpdir(), "linear-counted-"));
  const source = join(scratch, "source");
  must(ergo(), ["build", "--go-text", source, "-o", join(scratch, "unused"), entry], root, env);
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
  must("go", ["build", "-ldflags=-w", "-o", out, "."], source, env);
  rmSync(scratch, { recursive: true });
}

export function build(root: string, route: Route, path: string) {
  mkdirSync(dirname(path), { recursive: true });
  if (route === "go") {
    // The Go route writes the path of Ergo's cache into the program, once for each file, and Go's
    // cache keeps an object with the path it was first built from. So one source gave programs 5 to 8
    // page faults apart. An Ergo cache at a path of one length and an empty Go cache for each build
    // make the bytes repeat, and the second does not grow by 0.4 GB a build.
    const objects = mkdtempSync(join(tmpdir(), "linear-objects-"));
    const env = { ERGO_CACHE: padded(tmpdir(), "linear-bench-ergo"), GOCACHE: objects };
    try {
      must(ergo(), ["build", "-o", path, entry], root, env);
      counted(root, `${path}.counted`, env);
    } finally {
      rmSync(objects, { recursive: true, force: true });
    }
    return;
  }
  const home = dirname(dirname(ergo()));
  must(join(home, "bin/ergo-self"), ["build", "-o", path, entry], root, {
    ERGO_STD: process.env.ERGO_STD ?? join(home, "std"),
  });
  const runtime = ["-I", join(home, "compiler/nativert")];
  const heap = join(import.meta.dir, "heap.c");
  must("cc", ["-O1", "-dynamiclib", ...runtime, "-o", `${path}.heap`, heap], root);
}

/** How a run of path counts its allocations: the program to run and its environment. */
export function counter(path: string, file: string) {
  if (existsSync(`${path}.counted`))
    return { program: `${path}.counted`, env: { LINEAR_BENCH_ALLOCS: file } };
  if (existsSync(`${path}.heap`))
    return { program: path, env: { DYLD_INSERT_LIBRARIES: `${path}.heap`, HEAP_FILE: file } };
  return undefined;
}

if (import.meta.main) {
  const option = (name: string) =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const path = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const route = routes.find((r) => r === (option("route") ?? "go"));
  if (!path || !route) throw new Error("bun bench/build.ts PATH [--root=...] [--route=go|native]");
  build(resolve(option("root") ?? join(import.meta.dir, "..")), route, resolve(path));
}
