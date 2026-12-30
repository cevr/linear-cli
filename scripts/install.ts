// Builds linear from the checked-out head with the pinned Ergo and puts that one file on PATH. It
// needs no checkout and no launcher afterwards.
//   ERGO=PATH bun scripts/install.ts [--to=FOLDER]     FOLDER is ~/.local/bin when none is named
// What stood there before stays beside it as linear.previous; `mv` it back to undo the install.
// scripts/install-check.ts proves the result.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compile, pin, repeatable, root, shipped, unpinned } from "./compile";

export const sha256 = (path: string) =>
  new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");

/** The head's commit, when the pinned Ergo builds it and no source of the program is edited. */
export function head(): string {
  const git = (...args: string[]) => {
    const done = spawnSync("git", args, { cwd: root, encoding: "utf8" });
    if (done.status !== 0) throw new Error(`git ${args.join(" ")}: ${done.stderr}`);
    return done.stdout.trim();
  };
  const fault = unpinned();
  if (fault) throw new Error(fault);
  const edited = git("status", "--porcelain", "--", "ergo", "ergo-toolchain.json");
  if (edited) throw new Error(`the source is not the head's:\n${edited}`);
  return git("rev-parse", "HEAD");
}

function install(folder: string) {
  const commit = head();
  mkdirSync(folder, { recursive: true });
  const target = join(folder, "linear");
  const partial = join(folder, `.linear.partial-${process.pid}`);
  const scratch = mkdtempSync(join(tmpdir(), "linear-install-"));
  try {
    const made = join(scratch, "linear");
    if (repeatable((env) => compile(shipped, made, undefined, env)) !== "go")
      throw new Error("unset ERGO_NATIVE: a native linear cannot reach Linear");
    // A copy: what ergo writes is a hard link into its cache, and install-check.ts would compare
    // a program that was changed in place with itself.
    writeFileSync(partial, readFileSync(made));
    chmodSync(partial, 0o755);
    const old = lstatSync(target, { throwIfNoEntry: false });
    // Installing the same program again keeps the older one as the way back.
    const same = old?.isFile() && sha256(target) === sha256(partial);
    if (old && !same) renameSync(target, join(folder, "linear.previous"));
    renameSync(partial, target);
  } finally {
    rmSync(partial, { force: true });
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log(`${target}: ${sha256(target)}\nhead ${commit}, Ergo ${pin.ergo}, ${pin.go}`);
}

if (import.meta.main) {
  const to = process.argv.find((arg) => arg.startsWith("--to="))?.slice("--to=".length);
  install(resolve(to ?? join(homedir(), ".local/bin")));
}
