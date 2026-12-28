// Counts heap allocations and bytes of each measured command on the Go route, and keeps where
// they are made: DIR/NAME.mem (every allocation, for `go tool pprof`) and DIR/program.
//   bun bench/allocs.ts [--root=CHECKOUT] [--json] [--profile=DIR]
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build, counter } from "./build";
import { commands, environment, serve } from "./commands";

const option = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const profile = option("profile");
const scratch = mkdtempSync(join(tmpdir(), "linear-allocs-"));
const file = join(scratch, "counts");
build(resolve(option("root") ?? join(import.meta.dir, "..")), "go", join(scratch, "program"));
const { program, env: counted } = counter(join(scratch, "program"), file)!;
if (profile) {
  mkdirSync(profile, { recursive: true });
  copyFileSync(program, join(profile, "program"));
}
const counts: Record<string, { allocs: number; bytes: number }> = {};
for (const command of commands) {
  const fake = serve(command.server);
  const cwd = join(scratch, command.name);
  mkdirSync(cwd);
  const env = environment(fake, cwd);
  const run = async (more: Record<string, string>) => {
    const child = Bun.spawn([program, ...command.args], {
      cwd,
      env: { ...env, ...more },
      stdout: "ignore",
      stderr: "ignore",
    });
    if ((await child.exited) !== command.exit) throw new Error(`${command.name}: exit`);
  };
  await run(counted);
  const [allocs, bytes] = readFileSync(file, "utf8").split(" ").map(Number);
  counts[command.name] = { allocs: allocs!, bytes: bytes! };
  if (profile) await run({ LINEAR_BENCH_PROFILE: join(resolve(profile), `${command.name}.mem`) });
  await fake.close();
}
rmSync(scratch, { recursive: true });
if (process.argv.includes("--json")) console.log(JSON.stringify(counts, null, 1));
else console.table(counts);
