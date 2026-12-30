// Exits 0 only when the linear on PATH is the program of the checked-out head, and its budgets hold.
//   ERGO=PATH bun scripts/install-check.ts [--binary-only]
// 1. It builds the head anew with the pinned Ergo (ergo-toolchain.json) and compares the bytes: a
//    build repeats byte for byte on one machine (compile.ts, repeatable).
// 2. It holds that program to the Go route's rows of bench/budgets.json. The installed program takes
//    no other origin than Linear's, so it is measured itself on its size and the commands that send
//    nothing; the commands that send a request are measured on the offline entry of the same build.
// --binary-only leaves out 2, for a machine that is no Mac: bench/meter.c reads macOS's counters.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { build } from "../bench/build";
import { pin, root } from "./compile";
import { entry, head, sha256 } from "./install";

/** The program that `linear` on PATH runs: through links, and through the launcher bin/linear. */
function onPath(): string {
  const named = Bun.which("linear");
  if (!named) throw new Error("no linear on PATH: ERGO=PATH bun run install:local");
  const file = realpathSync(named);
  if (readFileSync(file).subarray(0, 2).toString() !== "#!") return file;
  const own = join(dirname(file), "linear-ergo");
  if (existsSync(own)) return own;
  return join(dirname(dirname(file)), "npm", `${process.platform}-${process.arch}`, "linear");
}

function bench(...args: string[]) {
  const done = spawnSync("bun", args, { cwd: root, encoding: "utf8" });
  const said = done.stdout.split("\n").filter((line) => /^(OVER BUDGET|RAISED)/.test(line));
  if (done.status !== 0) throw new Error([...said, done.stderr].join("\n").trim());
}

function check(scratch: string, budgets: boolean) {
  const program = onPath();
  console.log(`linear on PATH: ${program}\n  sha256 ${sha256(program)}`);
  const commit = head();
  console.log(`head ${commit}, Ergo ${pin.ergo}, ${pin.go}`);
  const made = join(scratch, "linear");
  build(root, "go", made, entry);
  console.log(`  sha256 ${sha256(made)}`);
  if (sha256(program) !== sha256(made))
    throw new Error(
      "linear on PATH is not the program of the head: ERGO=PATH bun run install:local",
    );
  if (!budgets) return console.log("the same program; budgets not measured (--binary-only)");
  bench("bench/budgets.ts", "--check");
  copyFileSync(program, made);
  const alone = "--only=version,help,issue-view-help,unknown";
  bench("bench/run.ts", `installed=${made}`, alone, "--budget=go");
  const offline = join(scratch, "offline");
  build(root, "go", offline);
  bench("bench/run.ts", `offline=${offline}`, "--budget=go");
  console.log("the same program; every budget of the Go route holds");
}

const scratch = mkdtempSync(join(tmpdir(), "linear-install-check-"));
try {
  check(scratch, !process.argv.includes("--binary-only"));
} catch (fault) {
  console.error(`install-check: ${(fault as Error).message}`);
  process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
