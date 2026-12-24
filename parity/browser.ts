// Builds nothing. `linear auth` opens the key page in the browser: the shipping binary
// runs the `open` it finds on the PATH, once, with that address, and says so when there is
// none. No key is typed, so nothing is asked of Linear.
//
//   bun parity/browser.ts --native=PATH
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const native = process.argv.find((arg) => arg.startsWith("--native="))?.slice(9);
if (!native) throw new Error("usage: bun parity/browser.ts --native=PATH");
const scratch = process.env.LINEAR_PARITY_SCRATCH ?? join(tmpdir(), "linear-browser");
mkdirSync(scratch, { recursive: true });
const page = "https://linear.app/settings/account/security";
const manual = "Could not open browser. Please visit the URL manually.";

async function auth(open?: string) {
  const home = mkdtempSync(join(scratch, "browser-"));
  const bin = join(home, "bin");
  mkdirSync(bin);
  if (open !== undefined) {
    writeFileSync(join(bin, "open"), open);
    chmodSync(join(bin, "open"), 0o755);
  }
  let out = "";
  const child = Bun.spawn([resolve(native!), "auth"], {
    cwd: home,
    env: {
      HOME: home,
      TERM: "xterm",
      PATH: bin,
      OPENED: join(home, "opened"),
      // Read by the reference alone; the shipping binary has no origin variable.
      LINEAR_PARITY_ORIGIN: "http://127.0.0.1:9",
      LINEAR_PARITY_STORAGE_ORIGIN: "http://127.0.0.1:9",
    },
    terminal: {
      cols: 100,
      rows: 30,
      data(terminal, part) {
        out += new TextDecoder().decode(part);
        if (out.includes("Paste your API key")) terminal.write("\x03");
      },
    },
  });
  const killer = setTimeout(() => child.kill("SIGKILL"), 10_000);
  await child.exited;
  clearTimeout(killer);
  const opened = join(home, "opened");
  const ran = existsSync(opened) ? readFileSync(opened, "utf8") : "";
  rmSync(home, { recursive: true, force: true });
  return { ran, manual: out.includes(manual), asked: out.includes("Paste your API key") };
}

const record = '#!/bin/sh\nprintf "%s\\n" "$#" "$@" >> "$OPENED"\n';
const cases = [
  ["open runs", await auth(record), { ran: `1\n${page}\n`, manual: false, asked: true }],
  [
    "open fails",
    await auth(`${record}exit 1\n`),
    { ran: `1\n${page}\n`, manual: true, asked: true },
  ],
  ["no open", await auth(), { ran: "", manual: true, asked: true }],
] as const;
let red = 0;
for (const [name, got, want] of cases)
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    red += 1;
    console.log(`RED auth, ${name}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
  }
console.log(`auth opens the key page: ${cases.length - red} of ${cases.length} cases`);
process.exit(red ? 1 : 0);
