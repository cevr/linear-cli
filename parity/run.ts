// Builds Go because process-visible CLI bytes, exits, filesystem changes and
// transport behavior cannot be established by an in-process checker.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  realpath,
  symlink,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { cases, generatedCases } from "./corpus";
import type { Case } from "./corpus";
import { fakeLinear } from "./fake-linear";
import { world } from "./world";
import { regressionCases } from "./regressions";
import { checkRootLookups } from "./lookup-property";
import { q99Equal } from "./owner-exceptions";
import { refusal } from "./upload-property";
import { frozen } from "./frozen";
import { original } from "./original";
import { usageCases, originalError, originalText } from "./usage";

const root = resolve(import.meta.dir, "..");
// --live runs the original beside the port on every case and compares the two
// runs; without it the port is compared with the original's recorded runs.
const live = process.argv.includes("--live");
// One owned scratch per pilot step; the default is the original pilot folder.
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? "/tmp/opencode/linear-port";
const candidate = process.argv.find((x) => x.startsWith("--binary="))?.slice("--binary=".length);
if (candidate && !(await realpath(candidate)).startsWith(`${scratch}/`))
  throw new Error("Candidate binary must be under the pilot scratch directory");
// --launcher runs every case through a copy of the real bin/linear, with the
// offline entry as its checkout sibling.
const launcher = process.argv.includes("--launcher");
if (launcher && candidate) throw new Error("--launcher cannot be combined with --binary");
const phaseArg = process.argv.find((x) => x.startsWith("--phase="));
const phase = phaseArg ? Number(phaseArg.split("=")[1]) : 6;
const caseArg = process.argv.find((x) => x.startsWith("--case="))?.split("=")[1];
const seeds = process.argv.find((x) => x.startsWith("--seed="))?.split("=")[1];
const property = process.argv.find((x) => x.startsWith("--property="))?.split("=")[1];
// --record keeps the original's live runs as records: of a whole regression suite
// that has none, or of the one fixed case --case names.
const record = process.argv.includes("--record");
const usage = process.argv.includes("--usage");
if (record && !live) throw new Error("--record needs --live");
if (usage && !live) throw new Error("--usage has no records; run it with --live");
let all = usage ? usageCases : seeds ? generatedCases(Number(seeds)) : cases;
const regressions = process.argv.find((arg) => arg.startsWith("--regressions="))?.slice(14);
if (regressions === "L0") await checkRootLookups(Number(seeds ?? 42));
if (regressions) all = regressionCases(regressions, Number(seeds ?? 42));
if (property)
  all = Array.from({ length: 12 }, (_, i) => generatedCases(Number(property) + i)).flat();
const selected = all.filter((c) => c.phase <= phase && (!caseArg || c.name === caseArg));
if (!selected.length) throw new Error("No parity cases selected");
await mkdir(scratch, { recursive: true });
// The property and regression cases compare with the TypeScript CLI's recorded
// outputs (parity/frozen); the fixed cases with parity/cases.
const originalDir = live ? original(scratch) : undefined;
const records =
  !live && (property || regressions)
    ? frozen(
        property ? "property" : `regressions-${regressions}`,
        property ?? seeds ?? 42,
        selected.length < all.length,
      )
    : undefined;

const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
// Exercise the real launcher, but bind only the offline entry. The shipped
// native entry must never accept the fake-origin environment variables.
let shim: string | undefined;
if (launcher) {
  const siblings = await mkdtemp(join(scratch, "launcher-"));
  shim = join(siblings, "linear");
  await writeFile(shim, await readFile(join(root, "bin/linear")), { mode: 0o755 });
  await symlink(join(root, "bin/linear-ergo-parity"), join(siblings, "linear-ergo"));
}
function setup(c: Case): string {
  const lines = ["set -eu", "umask 022"];
  for (const [path, text] of Object.entries(c.files ?? {})) {
    lines.push(`mkdir -p ${quote(dirname(path))}`, `printf %s ${quote(text)} > ${quote(path)}`);
  }
  for (const [path, to] of Object.entries(c.links ?? {}))
    lines.push(`mkdir -p ${quote(dirname(path))}`, `ln -s ${quote(to)} ${quote(path)}`);
  for (const [path, mode] of Object.entries(c.modes ?? {}))
    lines.push(`chmod ${mode.toString(8).padStart(3, "0")} ${quote(path)}`);
  if (c.tokenFile)
    lines.push(
      "mkdir -p .config/linear",
      "umask 077",
      "printf 'pilot-test-token\\n' > .config/linear/token",
      "umask 022",
    );
  if (c.symlink)
    lines.push(
      "printf 'query { viewer { id } }\\n' > ../outside-query.graphql",
      "ln -s ../outside-query.graphql escape.graphql",
    );
  return `${lines.join("\n")}\n`;
}
function caseEnv(c: Case): string {
  const lines = ["HOME=."];
  if (!c.noToken)
    lines.push(`LINEAR_API_KEY=${c.badEnvToken ? "wrong-fixture-token" : "pilot-test-token"}`);
  return `${lines.join("\n")}\n`;
}

// expectedOf is the original's run as the port should give it.
function expectedOf(r: Result): Result {
  return { ...r, out: originalText(r.out), err: originalError(r.err) };
}

// declaredDetail names a refusal whose detail after the prefix is the port's own
// (declared-differences.md). Its prefix, status and effects stay the original's.
const ownDetail = ["Invalid input: Invalid GraphQL document: ", "File Error: "];
function declaredDetail(expected: Result, actual: Result): boolean {
  return ownDetail.some((prefix) =>
    [expected, actual].every((r) => r.err.startsWith(prefix) && r.err.length > prefix.length + 1),
  );
}

// judged: where the original prints only its error for a raw mutation, the port prints
// Linear's answer, what became of each change, the same error, and whether the change may
// have been made. Which of these each answer gets is parity/writes.ts's to say.
const doubt =
  "The change may or may not have been made. It was not retried: check Linear before you run it again.\n";
function judged(c: Case, expected: Result, actual: Result): boolean {
  if (!c.args.includes("--allow-mutation") || expected.status !== 1 || expected.out !== "")
    return false;
  if (actual.out !== "") {
    try {
      JSON.parse(actual.out);
    } catch {
      return false;
    }
  }
  const said = actual.err.replace(/^Changes: [^\n]*\n/, "").replace(doubt, "");
  return (
    JSON.stringify({ ...expected, out: actual.out }) === JSON.stringify({ ...actual, err: said })
  );
}

// whyDifferent names why the two raw runs of a case differ; undefined when they
// are equal. It only names: the checks below decide whether a difference is allowed.
function whyDifferent(c: Case, theirs: Result, port: Result): string | undefined {
  const same = (a: Result, b: Result) => JSON.stringify(a) === JSON.stringify(b);
  if (same(theirs, port)) return undefined;
  if (c.declared === "q101")
    return "an upload URL with user information or a port is refused (q101)";
  if (same({ ...theirs, err: originalError(theirs.err) }, port))
    return "macOS names another step for an unreadable query file";
  if (same(expectedOf(theirs), port))
    return /^linear v/.test(theirs.out)
      ? "the version number"
      : "help without the lines of --wizard, --completions and --log-level";
  if (declaredDetail(expectedOf(theirs), port)) return "the port's own text after the prefix";
  if (judged(c, expectedOf(theirs), port))
    return "a raw mutation prints Linear's answer and what became of each change";
  if (q99Equal(c.name, theirs, port)) return "an owner-approved text (q99)";
  return "NOT DECLARED";
}

type Result = { out: string; err: string; status: number; files: unknown[]; mutations: unknown[] };
function confirmNoOwnedProcesses(pid: number | undefined, name: string) {
  // Inspect only process identity fields, never another session's arguments.
  const ps = spawnSync("ps", ["-eo", "pid,ppid,pgid,stat,comm"], { encoding: "utf8" });
  if (ps.status !== 0) throw new Error("Could not check owned process cleanup");
  const leftovers = ps.stdout.split("\n").filter((line) => {
    const fields = line.trim().split(/\s+/);
    return fields[2] === String(pid) && !fields[3]?.startsWith("Z");
  });
  if (leftovers.length)
    throw new Error(`${name}: owned process group remains: ${leftovers.join("; ")}`);
}
async function snapshot(folder: string, prefix = ""): Promise<unknown[]> {
  const entries: unknown[] = [];
  for (const name of (await readdir(join(folder, prefix))).sort()) {
    const path = join(prefix, name);
    if (path === "escape.graphql") continue;
    const info = await lstat(join(folder, path));
    if (info.isSymbolicLink()) entries.push({ path, link: await readlink(join(folder, path)) });
    else if (info.isDirectory()) entries.push(...(await snapshot(folder, path)));
    else
      entries.push({
        path,
        mode: (info.mode & 0o777).toString(8),
        sha256: createHash("sha256")
          .update(await readFile(join(folder, path)))
          .digest("hex"),
      });
  }
  return entries;
}

function processArgs(command: string, args: string[], c: Case) {
  if (!c.argvBytes) return { command, args };
  const rawArgs = args.map(
    (arg, i) => c.argvBytes![i - (args.length - c.args.length)] ?? Buffer.from(arg).toString("hex"),
  );
  return { command: "perl", args: [join(root, "parity/argv.pl"), command, ...rawArgs] };
}

async function run(c: Case, from?: string): Promise<Result> {
  const w = world(c.seed ?? 1);
  if (c.scenario === "empty") {
    w.teams.length = 0;
    w.projects.length = 0;
    w.issues.length = 0;
  }
  if (c.scenario === "one-team") w.teams.length = 1;
  if (c.scenario === "unsafe-names")
    w.issues[0]!.description =
      "[../../escape.txt](https://uploads.linear.app/a) ![.env](https://uploads.linear.app/b)";
  if (c.scenario === "duplicate-names")
    w.issues[0]!.description =
      "[trace.txt](https://uploads.linear.app/a) [trace.txt](https://uploads.linear.app/b) [trace.txt](https://uploads.linear.app/a)";
  const fake = fakeLinear(w, c.failure, 0, c.apiError, c.answer);
  const dir = await mkdtemp(`${scratch}/case-${c.name}-`);
  for (const [name, text] of Object.entries(c.files ?? {})) {
    const file = join(dir, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text, { mode: 0o644 });
  }
  if (c.tokenFile || c.tokenText !== undefined) {
    await mkdir(join(dir, ".config/linear"), { recursive: true });
    await writeFile(join(dir, ".config/linear/token"), c.tokenText ?? "pilot-test-token\n", {
      mode: 0o600,
    });
  }
  if (c.symlink) {
    const outside = join(scratch, "outside-query.graphql");
    await writeFile(outside, "query { viewer { id } }\n");
    await symlink(outside, join(dir, "escape.graphql"));
  }
  for (const [name, to] of Object.entries(c.links ?? {})) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await symlink(to, join(dir, name));
  }
  // Restore readable modes before the snapshot and on every exit path.
  const unlock = async () => {
    for (const name of Object.keys(c.modes ?? {}))
      await chmod(join(dir, name), (await lstat(join(dir, name))).isDirectory() ? 0o755 : 0o644);
  };
  for (const [name, mode] of Object.entries(c.modes ?? {})) await chmod(join(dir, name), mode);
  const env: Record<string, string> = {
    BUN_RUNTIME_TRANSPILER_CACHE_PATH: join(scratch, "transpiler-cache"),
    BUN_INSTALL_CACHE_DIR: join(scratch, "install-cache"),
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: dir,
    LINEAR_PARITY_HOME: dir,
    LINEAR_PARITY_ORIGIN: fake.origin,
    LINEAR_PARITY_STORAGE_ORIGIN: fake.storageOrigin,
    NO_COLOR: "1",
    TZ: "UTC",
  };
  if (!c.noToken)
    env.LINEAR_API_KEY = c.envToken ?? (c.badEnvToken ? "wrong-fixture-token" : "pilot-test-token");
  Object.assign(env, c.vars);
  if (env.HOME !== dir) throw new Error("runner-uses-owner-home survived");
  const command = from ?? shim ?? candidate ?? join(root, "bin/linear-ergo-parity");
  let out = "",
    err = "";
  const launch = processArgs(command, c.args, c);
  const child = spawn(launch.command, launch.args, {
    cwd: dir,
    env,
    detached: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let active = true;
  const stop = () => {
    if (active && child.pid) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch (e: any) {
        if (e.code !== "ESRCH") throw e;
      }
    }
  };
  // Deadline only stops a hung case; no assertion depends on elapsed time.
  const timer = setTimeout(stop, 30_000);
  const stopSignal = () => stop();
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, stopSignal);
  let overflow = false;
  child.stdout.on("data", (b) => {
    out += b;
    if (Buffer.byteLength(out) > 1_048_576) {
      overflow = true;
      stop();
    }
  });
  child.stderr.on("data", (b) => {
    err += b;
    if (Buffer.byteLength(err) > 1_048_576) {
      overflow = true;
      stop();
    }
  });
  child.stdin.end();
  try {
    const status = await new Promise<number>((ok, fail) => {
      child.once("error", fail);
      child.once("close", (code, signal) =>
        signal ? fail(new Error(`${c.name}: child ended by ${signal}`)) : ok(code ?? 1),
      );
    });
    if (overflow) throw new Error(`${c.name}: child output exceeded cap`);
    if (fake.storageHeaders.some(Boolean)) throw new Error(`${c.name}: credential reached storage`);
    if (!usage && c.args.includes("--dry-run") && fake.mutations.length)
      throw new Error(`${c.name}: dry-run-sends-mutation survived`);
    if (
      status === 0 &&
      !usage &&
      c.args[0] === "issue" &&
      c.args[1] === "create" &&
      !c.args.includes("--dry-run")
    ) {
      const created = w.issues.find((issue) => issue.identifier === "ENG-999");
      if (!created || !out.includes(created.identifier))
        throw new Error(`${c.name}: fake-forgets-created-issue survived`);
    }
    if (
      status === 0 &&
      !usage &&
      c.args[0] === "issue" &&
      c.args[1] === "comment" &&
      !c.args.includes("--dry-run") &&
      !w.comments.some((comment) => comment.id === "00000000-0000-4000-8000-000000000199")
    )
      throw new Error(`${c.name}: fake-forgets-created-comment survived`);
    const normalize = (s: string) => s.replaceAll(dir, "$CASE");
    await unlock();
    return {
      out: normalize(out),
      err: normalize(err),
      status,
      files: await snapshot(dir),
      mutations: fake.mutations,
    };
  } finally {
    stop();
    active = false;
    clearTimeout(timer);
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.off(signal, stopSignal);
    await unlock();
    await fake.close();
    confirmNoOwnedProcesses(child.pid, c.name);
  }
}

const taped: Record<string, Result> = {};
const agreement: { name: string; reason?: string }[] = [];
let differences = 0;
let details = 0;
for (const c of selected) {
  const actual = await run(c);
  // A broken fake must not silently become an all-failure golden corpus.
  const failures = new Set([
    "download-notfound",
    "no-token",
    "unauthorized",
    "api-500",
    "api-errors",
    "limit-low",
    "limit-high",
    "repeated-flag",
    "view-missing",
    "view-bad-selector",
    "start-missing",
    "create-missing-title",
    "create-multiple-teams",
    "create-unknown-team",
    "create-unknown-project",
    "create-bad-priority",
    "graphql-mutation-denied",
    "graphql-invalid",
    "graphql-file-escape",
    "download-foreign-host",
    "download-exists",
    "config-malformed",
    "config-invalid-type",
    "view-interactive-no-terminal",
    "start-interactive-no-terminal",
    "create-interactive-no-terminal",
  ]);
  // view, start and create --interactive with no terminal: the original quit as an
  // interrupt (130); the port refuses with status 1 (declared).
  const wantedStatus = c.expectedStatus ?? (failures.has(c.name) ? 1 : 0);
  if (!usage && !regressions && actual.status !== wantedStatus)
    throw new Error(
      `${c.name}: expected exit ${wantedStatus}, got ${actual.status}: ${actual.err}`,
    );
  // The original's run of this case, byte for byte as it was.
  const said = live ? await run(c, originalDir) : undefined;
  if (said) agreement.push({ name: c.name, reason: whyDifferent(c, said, actual) });
  if (said) taped[c.name] = said;
  const path = join(import.meta.dir, "cases", c.name);
  if (regressions && c.declared === "q101") {
    // q101: the port refuses non-empty user information and non-443 ports
    // that the original's parser accepts. Exactly the refusal, nothing else.
    const refused = { out: "", err: refusal(c.args[2]!), status: 1, files: [], mutations: [] };
    if (JSON.stringify(actual) !== JSON.stringify(refused)) {
      console.error(JSON.stringify({ args: c.args, refused, actual }, null, 2));
      throw new Error(`${c.name}: q101 refusal mismatch`);
    }
  } else if (usage || property || regressions) {
    const reference = expectedOf(said ?? records!.get<Result>(c.name));
    if (process.argv.includes("--trace"))
      console.log(JSON.stringify({ name: c.name, args: c.args, reference, actual }));
    if (!usage && reference.status !== wantedStatus)
      throw new Error(
        `${c.name}: TS control expected ${wantedStatus}, got ${reference.status}: ${reference.err}`,
      );
    if (judged(c, reference, actual))
      Object.assign(reference, { out: actual.out, err: actual.err });
    if (usage && declaredDetail(reference, actual)) {
      details++;
      reference.err = actual.err;
    }
    if (usage && JSON.stringify(reference) !== JSON.stringify(actual)) {
      // Every difference is told, then the run fails.
      differences++;
      console.error(`differs ${c.name}: linear ${JSON.stringify(c.args)}`);
      for (const key of ["status", "out", "err", "files", "mutations"] as const)
        if (JSON.stringify(reference[key]) !== JSON.stringify(actual[key]))
          console.error(
            `  ${key}\n    original ${JSON.stringify(reference[key])}\n    port     ${JSON.stringify(actual[key])}`,
          );
      continue;
    }
    if (JSON.stringify(reference) !== JSON.stringify(actual)) {
      console.error(
        JSON.stringify(
          {
            world: world(c.seed),
            args: c.args,
            argvBytes: c.argvBytes,
            apiError: c.apiError,
            reference,
            actual,
            replay: `bun parity/run.ts ${regressions ? `--regressions=${regressions} --seed=${c.seed}` : `--property=${c.seed}`} --phase=${phase} --case=${c.name}${launcher ? " --launcher" : ""}`,
          },
          null,
          2,
        ),
      );
      throw new Error(`${c.name}: parity mismatch`);
    }
  } else {
    // The portable example-format export must stay in sync with its corpus source.
    if (
      (await readFile(join(path, "args"), "utf8")) !== `${c.args.join("\n")}\n` ||
      (await readFile(join(path, "env"), "utf8")) !== caseEnv(c) ||
      (await readFile(join(path, "setup.sh"), "utf8")) !== setup(c) ||
      (await readFile(join(path, "stdin"), "utf8")) !== ""
    ) {
      throw new Error(
        `${c.name}: portable case inputs drifted; the corpus no longer matches the recorded case`,
      );
    }
    const recorded = {
      out: await readFile(join(path, "expected.out"), "utf8"),
      err: await readFile(join(path, "expected.err"), "utf8"),
      status: Number(await readFile(join(path, "expected.status"), "utf8")),
      files: JSON.parse(await readFile(join(path, "expected.files"), "utf8")),
      mutations: JSON.parse(await readFile(join(path, "expected.mutations"), "utf8")),
    };
    const expected = expectedOf(said ?? recorded);
    if (c.name === "graphql-invalid") {
      const prefix = "Invalid input: Invalid GraphQL document: ";
      if (!actual.err.startsWith(prefix) || actual.err.length <= prefix.length + 1)
        throw new Error("graphql-invalid: parser diagnostic prefix or detail is absent");
      expected.err = actual.err;
    }
    // q99 does not rewrite a TS result to look equal. It checks the narrowly
    // approved native contract and preserves file/mutation/status assertions.
    const exception = q99Equal(c.name, expected, actual);
    if (!(exception ?? JSON.stringify(expected) === JSON.stringify(actual))) {
      console.error(
        JSON.stringify(
          {
            name: c.name,
            world: world(c.seed ?? 1),
            args: c.args,
            expected,
            actual,
            replay: `bun parity/run.ts --case=${c.name} --phase=${c.phase}`,
          },
          null,
          2,
        ),
      );
      throw new Error(`${c.name}: parity mismatch`);
    }
  }
  console.log(`ok ${c.name}`);
}
if (differences) throw new Error(`${differences} of ${selected.length} cases differ`);
records?.done();
if (record) {
  if (Boolean(regressions) === Boolean(caseArg) || property || (seeds && !regressions))
    throw new Error("--record keeps one whole regression suite or one fixed case");
}
if (record && caseArg) {
  const path = join(import.meta.dir, "cases", caseArg);
  const said = taped[caseArg]!;
  await writeFile(join(path, "expected.out"), said.out);
  await writeFile(join(path, "expected.err"), said.err);
  await writeFile(join(path, "expected.status"), String(said.status));
  await writeFile(join(path, "expected.files"), JSON.stringify(said.files));
  await writeFile(join(path, "expected.mutations"), JSON.stringify(said.mutations));
} else if (record) {
  const name = `regressions-${regressions}-${seeds ?? 42}.json`;
  await writeFile(join(import.meta.dir, "frozen", name), `${JSON.stringify(taped, null, 1)}\n`, {
    flag: "wx",
  });
}
const tally = process.argv.find((arg) => arg.startsWith("--agree="))?.slice("--agree=".length);
if (tally) await writeFile(tally, JSON.stringify(agreement));
if (details) console.log(`${details} refusals compared up to their declared own detail`);
console.log(`EXIT: 0 (${selected.length} cases${live ? ", against the running original" : ""})`);
