# @cvr/linear

## 0.8.2

### Patch Changes

- [#15](https://github.com/cevr/linear-cli/pull/15) [`24047d1`](https://github.com/cevr/linear-cli/commit/24047d179fd06d77a6afe50cddea628233206ab9) Thanks [@cevr](https://github.com/cevr)! - `linear api graphql` reads a large answer with about 6% fewer instructions in the Go build and about 3% fewer in the native one.

  What stands above the build from before the climbs (0.8.0), with the numbers in `bench/JOIN.md`:

  - The program is 2.4% larger in the Go build and 2.2% in the native one. That pays for reading and writing answers without building each value first: native `issue view` costs 4.5 times fewer instructions, `issue list` 1.6.
  - In the Go build `issue list --json` costs 0.8% more instructions, and the other short commands that send a request 0.2 to 0.5%.
  - Short commands take up to 1.3% more page faults and peak up to 0.7% higher, one or two pages of 16 KB.

## 0.8.1

### Patch Changes

- [#13](https://github.com/cevr/linear-cli/pull/13) [`09eb173`](https://github.com/cevr/linear-cli/commit/09eb17344590bc6649638b8ea9e486a1ec17e7e7) Thanks [@cevr](https://github.com/cevr)! - Read and print large answers with less work: `issue view` sends one request where it sent up to six.

  Short commands of the Go build may peak a few 16 KB pages higher than before: `--version` 1.0%, `issue view --help` 1.7%, an unknown command 1.0%, `team list` 1.9%, `project list --json` 3.0%, `issue create` 0.9%. Some commands of the native build take up to 2.5% more page faults. `bench/JOIN.md` has the numbers.

## 0.8.0

### Minor Changes

- [`5cc9ae7`](https://github.com/cevr/linear-cli/commit/5cc9ae73ee7e3fbffe658e07fba40d7d0c2c97f5) Thanks [@cevr](https://github.com/cevr)! - Help and usage errors are the 0.6.0 ones again: `linear` alone prints its help, a group alone prints a hint, `--no-<flag>` turns a flag off, and a misspelled command or flag gets a suggestion.

- [`431018d`](https://github.com/cevr/linear-cli/commit/431018dacb462b5ef21a01abd67dec3b3b9dc6f1) Thanks [@cevr](https://github.com/cevr)! - A change is told as made only when Linear's answer proves it. Before, `issue start` said `Started` even when Linear answered `success: false`.

  - When Linear refuses a change, the command exits 1 and says so.
  - When nobody can say what became of a change (no answer, half an answer, a server error), the command exits 1 and says that the change may or may not have been made and that it was not retried.
  - `api graphql` always prints Linear's answer to a mutation. It exits 1 when a change was refused or may not have been made, and names what became of each one. A change whose `success` the document does not ask for is never called made: the command says that its outcome is not judged.
  - `linear auth` opens the browser without `LINEAR_API_KEY` in its environment.
  - A request that gets no answer ends after 120 seconds.
  - `LINEAR_API_KEY` is read from `.env` files in the working directory again.

## 0.7.0

### Minor Changes

- [#10](https://github.com/cevr/linear-cli/pull/10) [`b1ac1e2`](https://github.com/cevr/linear-cli/commit/b1ac1e24925e703b32cfd7ec2d0be379a35ceae0) Thanks [@cevr](https://github.com/cevr)! - `linear` is now a native binary built with [Ergo](https://github.com/cevr/ergo). The package holds a small `sh` launcher and one binary per platform. It no longer compiles with Bun at install time and needs no Bun or Node to run.

  What you will notice:

  - Supported platforms are macOS and Linux on arm64 and x64. On any other platform the launcher prints one line and exits 1.
  - Cancelling a prompt (Escape, Ctrl-C or Ctrl-D) exits 1 with `Cancelled`. Before, it exited 130. A prompt with no terminal on standard input fails with a message instead of reading from the pipe.
  - Help and usage-error text use a new layout. Failures still exit 1.
  - `--wizard`, `--completions` and `--log-level` are gone.
  - Upload URLs that carry user information or a port other than 443 are refused.
  - Each command sends one smaller GraphQL request. JSON output escapes U+2028 and U+2029.

## 0.6.0

### Minor Changes

- [`ca0ac6b`](https://github.com/cevr/linear-cli/commit/ca0ac6b5f881bc7268918bcb95be37724b4e5d32) Thanks [@cevr](https://github.com/cevr)! - Upgrade to Effect 4.1.2 while preserving existing command defaults, JSON output, and token/config locations. Configuration files now use Effect's TOML parser instead of a separate dependency.

  The upgraded CLI parser rejects repeated single-value flags and unexpected positional arguments. Pass flags such as `--limit` only once and remove surplus arguments from scripts.

## 0.5.1

### Patch Changes

- [`c9cfbab`](https://github.com/cevr/linear-cli/commit/c9cfbab102542420327a03885c8142627b176d58) Thanks [@cevr](https://github.com/cevr)! - Move to Effect 4.0.0.

## 0.5.0

### Minor Changes

- [`9e483ab`](https://github.com/cevr/linear-cli/commit/9e483ab913c4187af387888b5b0457df75859f09) Thanks [@cevr](https://github.com/cevr)! - Add `linear issue files` and `linear file download` to list and download files uploaded to Linear. The token is sent only to `uploads.linear.app` and never to a redirect target.

### Patch Changes

- [`d27ab36`](https://github.com/cevr/linear-cli/commit/d27ab3636a74564b0c4c1883912b5842035dd7d6) Thanks [@cevr](https://github.com/cevr)! - Replace ternaries with named helpers and route randomness through the Crypto service. Behavior is unchanged.

- [`a1edad8`](https://github.com/cevr/linear-cli/commit/a1edad8bc7501d639f1fad93c711eb57ba53b7d3) Thanks [@cevr](https://github.com/cevr)! - Point the typecheck script at the Effect-patched tsc binary

  `typecheck` now runs `tsc --noEmit` instead of `tsgo --noEmit`. Only the `tsc`
  binary of the `typescript` and `@typescript/native` packages is patched by
  `effect-tsgo patch`; the `tsgo` binary ships from `@typescript/native-preview`
  and is never patched, so the Effect diagnostic channel was silently inert.
  `@typescript/native-preview` stays installed.

  `strictEffectProvide` is set to its upstream default of `off`. The rule has no
  entry-point detection, so it fires on the single legitimate `Effect.provide` at
  the CLI entry point in `src/main.ts`, and `ignoreEffectWarningsInTscExitCode`
  is `false`. `multipleEffectProvide` still guards chained provides.

- [`152d9ed`](https://github.com/cevr/linear-cli/commit/152d9ed5e0ad539a947c09e602070e39e1c32b85) Thanks [@cevr](https://github.com/cevr)! - Fix the Effect diagnostics hidden by the unpatched tsgo binary

  `effect-tsgo patch` only patches the `tsc` binary of the `typescript` and
  `@typescript/native` packages. The `tsgo` binary comes from
  `@typescript/native-preview`, which is never patched, so `typecheck` has been
  reporting zero Effect diagnostics. Running the patched `tsc` binary revealed
  19 diagnostics, now fixed:

  - Chained `Effect.provide` calls are merged into a single provide per site.
  - `Effect.succeed(undefined)` is replaced by a shared `succeedUndefined`
    constant that keeps the `T | undefined` type required by `Schema.optional`.
  - Catch-then-succeed recovery uses `Effect.orElseSucceed`.
  - The finite issue priority value uses `Schema.Finite`.

  The typecheck script now runs the patched `tsc` binary, so these diagnostics
  are enforced from here on.

## 0.4.0

### Minor Changes

- [`fc24f55`](https://github.com/cevr/linear-cli/commit/fc24f55512075288b27833310b70ffd166262330) Thanks [@cevr](https://github.com/cevr)! - Harden agent workflows with explicit interactive mode, dry-run issue starts, validated issue selectors, workspace-confined GraphQL files, and complete command help examples.

## 0.3.0

### Minor Changes

- [`4476da2`](https://github.com/cevr/linear-cli/commit/4476da23053083d7ff74d1cc19dbf38d51de7b90) Thanks [@cevr](https://github.com/cevr)! - Upgrade to Effect 4 beta and TypeScript 7, add stable JSON and bulk issue reads for agents, expose comments, sub-issues, relations, and projects, support non-interactive dry-run issue creation and comments, and add an authenticated GraphQL escape hatch.

## 0.2.0

### Minor Changes

- [`371ae72`](https://github.com/cevr/linear-cli/commit/371ae72705442e5ca24a72e3041bf9ecea94473e) Thanks [@cevr](https://github.com/cevr)! - Upgrade dependencies and add linting/formatting tooling
  - Upgrade Effect ecosystem to 3.19, Linear SDK to 71, vitest to 4
  - Add oxlint, oxfmt for linting/formatting
  - Add lefthook for git hooks
  - Add gate script for CI checks
  - Apply consistent code style with semicolons
