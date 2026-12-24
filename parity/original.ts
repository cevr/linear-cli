// The TypeScript CLI the port replaced, from this repository's history: the
// last commit that holds it, unpacked once under the scratch folder with its
// locked packages, and compiled as its package's postinstall did, with
// original-preload.ts in front. bun install reads the public registry; nothing else here
// uses a network.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const originalCommit = "b3c0466";
const root = resolve(import.meta.dir, "..");

function sh(cwd: string, command: string) {
  const done = spawnSync("/bin/sh", ["-c", command], { cwd, encoding: "utf8" });
  if (done.status !== 0) throw new Error(`${command}: ${done.stderr || done.stdout}`);
}

/** The original's program. */
export function original(scratch: string): string {
  const dir = join(scratch, `original-${originalCommit}`);
  const program = join(dir, "linear");
  if (existsSync(program)) return program;
  const partial = `${dir}.partial-${process.pid}`;
  mkdirSync(partial, { recursive: true });
  sh(
    root,
    `git archive ${originalCommit} src package.json bun.lock tsconfig.json | tar -x -C '${partial}'`,
  );
  sh(partial, "bun install --frozen-lockfile --ignore-scripts --production");
  copyFileSync(join(import.meta.dir, "original-preload.ts"), join(partial, "offline.ts"));
  writeFileSync(join(partial, "entry.ts"), 'import "./offline";\nimport "./src/main";\n');
  sh(partial, "bun build ./entry.ts --compile --outfile linear");
  renameSync(partial, dir);
  return program;
}

if (import.meta.main) {
  const scratch = process.argv[2];
  if (!scratch) throw new Error("usage: bun parity/original.ts SCRATCH");
  console.log(original(scratch));
}
