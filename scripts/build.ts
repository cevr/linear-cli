// Builds the shipped binary and the offline parity entry (Linear and storage URLs
// go to a loopback fake only). Installs and links nothing.
import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { compile, root } from "./compile";

await mkdir(join(root, "bin"), { recursive: true });
await chmod(join(root, "bin/linear"), 0o755);
for (const [pkg, out] of [
  ["ergo/cmd/linear", "bin/linear-ergo"],
  ["ergo/cmd/linear-parity", "bin/linear-ergo-parity"],
] as const)
  console.log(`${out} (${compile(pkg, out)})`);
