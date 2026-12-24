// One Ergo program to one binary. ergo's Go route builds what ships. The native
// compiler (`ergo-self`) builds it only when ERGO_NATIVE names that compiler,
// until ergo/GAPS.md 1 and 5 are fixed: on macOS it cannot link linear, and its
// http refuses an upload URL that the original downloads.
import { spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

export const root = join(import.meta.dir, "..");

export function ergo(): string {
  const named = process.env.ERGO ?? Bun.which("ergo");
  if (!named) throw new Error("no Ergo compiler: set ERGO, or put ergo on PATH");
  return named;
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
export function compile(pkg: string, out: string, platform?: string): "native" | "go" {
  if (process.env.ERGO_NATIVE) {
    const refusal = compileNative(pkg, out, platform);
    if (refusal === undefined) return "native";
    console.error(`${pkg}: ${refusal.slice(0, 300)}\n${pkg}: built by the Go route`);
  }
  const target = platform ? ["--platform", platform] : [];
  const done = spawnSync(ergo(), ["build", ...target, "-o", out, pkg], {
    cwd: root,
    stdio: ["ignore", 2, 2],
  });
  if (done.status !== 0) throw new Error(`ergo build ${pkg} exited ${done.status}`);
  return "go";
}
