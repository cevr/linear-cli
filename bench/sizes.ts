// Where a Mach-O binary's bytes are: by section, and by package when it is a Go binary.
import { spawnSync } from "node:child_process";

function lines(command: string, args: string[]): string[] {
  const done = spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  return done.status === 0 ? done.stdout.split("\n") : [];
}

export function sizes(path: string) {
  const sections: Record<string, number> = {};
  for (const line of lines("size", ["-m", path])) {
    const found = /^\s*(Section|Segment) (\S+): (\d+)(.*)$/.exec(line);
    if (!found || found[2] === "__PAGEZERO" || found[4]!.includes("zerofill")) continue;
    if (found[1] === "Section" || found[2] === "__LINKEDIT") sections[found[2]!] = Number(found[3]);
  }
  const packages: Record<string, number> = {};
  // A stripped Go binary has no symbol sizes; its function table still names each function.
  for (const line of lines("go", [
    "run",
    new URL("./packages.go", import.meta.url).pathname,
    path,
  ])) {
    const [name, bytes] = line.split("\t");
    if (bytes) packages[name!] = Number(bytes);
  }
  return { sections, packages };
}
