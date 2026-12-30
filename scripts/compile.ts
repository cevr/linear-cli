// One Ergo program to one binary. ergo's Go route builds what ships. The native
// compiler (`ergo-self`) builds it only when ERGO_NATIVE names that compiler,
// until ergo/GAPS.md 1, 5, 7 and 12 are fixed: its http speaks no TLS, so a native
// linear cannot reach Linear.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const root = join(import.meta.dir, "..");

export function ergo(): string {
  const named = process.env.ERGO ?? Bun.which("ergo");
  if (!named) throw new Error("no Ergo compiler: set ERGO, or put ergo on PATH");
  return named;
}

/** The program that ships. */
export const shipped = "ergo/cmd/linear";

export type Pin = { go: string; ergo: string; repository: string };
export const pin = JSON.parse(readFileSync(join(root, "ergo-toolchain.json"), "utf8")) as Pin;

/** Why the compiler and the Go on PATH are not the pinned ones; undefined when they are. */
export function unpinned(): string | undefined {
  const go = (args: string[]) =>
    spawnSync("go", args, { cwd: root, encoding: "utf8" }).stdout ?? "";
  const stamp = go(["version", "-m", ergo()]);
  const commit = /vcs\.revision=(\S+)/.exec(stamp)?.[1];
  if (commit !== pin.ergo)
    return `${ergo()} was built from Ergo ${commit ?? "at no commit it names"}, and the pin is ${pin.ergo}`;
  if (!stamp.includes("vcs.modified=false")) return `${ergo()} was built from an edited checkout`;
  const version = go(["env", "GOVERSION"]).trim();
  return version === pin.go ? undefined : `go on PATH is ${version}, and the pin is ${pin.go}`;
}

/** A new folder under `under` whose path is of 10 folders and 120 bytes, wherever `under` is. */
export function padded(under: string, name: string): string {
  let folder = join(realpathSync(under), name);
  while (folder.split("/").length < 10) folder = join(folder, "p");
  folder = join(folder, "p".repeat(Math.max(1, 120 - folder.length - 1)));
  mkdirSync(folder, { recursive: true });
  return folder;
}

/** Runs `make` with the environment in which one source gives one program, byte for byte.
 * The Go route writes the path of Ergo's cache into the program, once for each file, and Go's
 * cache keeps an object with the path it was first built from. So one source gave programs 5 to 8
 * page faults apart. An Ergo cache at one path of the home folder (a TMPDIR is not the same in every
 * session) and an empty Go cache for each build make the bytes repeat, and the second does not grow
 * by 0.4 GB a build. */
export function repeatable<T>(make: (env: Record<string, string>) => T): T {
  const caches = join(homedir(), ".cache");
  mkdirSync(caches, { recursive: true });
  const objects = mkdtempSync(join(tmpdir(), "linear-objects-"));
  try {
    return make({ ERGO_CACHE: padded(caches, "linear-ergo"), GOCACHE: objects });
  } finally {
    rmSync(objects, { recursive: true, force: true });
  }
}

function native(): string | undefined {
  const named = process.env.ERGO_NATIVE ?? join(dirname(realpathSync(ergo())), "ergo-self");
  return existsSync(named) ? named : undefined;
}

/** Why the native compiler did not build pkg into out; undefined when it did. */
export function compileNative(pkg: string, out: string, platform?: string): string | undefined {
  const compiler = native();
  if (!compiler) return "no native compiler (ergo-self) beside ergo";
  const std = process.env.ERGO_STD ?? join(dirname(dirname(realpathSync(compiler))), "std");
  const target = platform ? ["--platform", platform] : [];
  const done = spawnSync(compiler, ["build", ...target, "-o", out, pkg], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ERGO_STD: std },
  });
  return done.status === 0 ? undefined : (done.stderr + done.stdout).trim();
}

/** Builds pkg into out and says which route did. */
export function compile(
  pkg: string,
  out: string,
  platform?: string,
  env?: Record<string, string>,
): "native" | "go" {
  if (process.env.ERGO_NATIVE) {
    const refusal = compileNative(pkg, out, platform);
    if (refusal === undefined) return "native";
    console.error(`${pkg}: ${refusal.slice(0, 300)}\n${pkg}: built by the Go route`);
  }
  const target = platform ? ["--platform", platform] : [];
  const done = spawnSync(ergo(), ["build", ...target, "-o", out, pkg], {
    cwd: root,
    stdio: ["ignore", 2, 2],
    env: { ...process.env, ...env },
  });
  if (done.status !== 0) throw new Error(`ergo build ${pkg} exited ${done.status}`);
  return "go";
}
