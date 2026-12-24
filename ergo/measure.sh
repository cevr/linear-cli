#!/bin/sh
# Measures the TypeScript original against this port and writes MEASURE.md.
# Needs macOS, bun, jq, git history back to the original, and the Ergo compiler
# in ERGO or on PATH. The first run fetches the original's locked packages.
set -eu
cd "$(dirname "$0")/.."
bun scripts/build.ts >&2
table=$(bun parity/measure.ts)
large=$(bun parity/large.ts)
agreement=$(bun parity/agree.ts)
printf '%s\n\n%s\n%s\n' "$table" "$large" "$agreement" >ergo/MEASURE.md
bunx oxfmt ergo/MEASURE.md
cat ergo/MEASURE.md
