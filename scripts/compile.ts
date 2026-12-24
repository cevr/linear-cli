// One Ergo program to one binary, by the native compiler when it can. That is
// `ergo-self` beside the ergo that ERGO names (or PATH holds); ERGO_NATIVE names
// another. When there is none, or it refuses the program, ergo's Go route builds
// it, and the refusal is printed. So linear ships native from the first compiler
// that links it (ergo/GAPS.md says what still refuses).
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
  const refusal = compileNative(pkg, out, platform);
  if (refusal === undefined) return "native";
  console.error(`${pkg}: ${refusal.slice(0, 300)}\n${pkg}: built by the Go route`);
  const target = platform ? ["--platform", platform] : [];
  const done = spawnSync(ergo(), ["build", ...target, "-o", out, pkg], {
    cwd: root,
    stdio: "inherit",
  });
  if (done.status !== 0) throw new Error(`ergo build ${pkg} exited ${done.status}`);
  return "go";
}
