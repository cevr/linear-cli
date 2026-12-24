#!/bin/sh
# Measures the TypeScript original against this port and writes MEASUREMENTS.md.
# Needs macOS, bun, git history back to the original, and the Ergo compiler in
# ERGO or on PATH. The first run fetches the original's locked packages.
set -eu
cd "$(dirname "$0")/.."
bun scripts/build.ts >&2
table=$(bun parity/measure.ts)
printf '%s\n' "$table" >ergo/MEASUREMENTS.md
bunx oxfmt ergo/MEASUREMENTS.md
cat ergo/MEASUREMENTS.md
