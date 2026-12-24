# Native port

Compiler: `ergo-toolchain.json`. Packaging: `parity/routing.md` (DIST2). No
installed command is changed. The production entry has a fixed API origin;
the offline entry accepts only literal IPv4 loopback HTTP origins.

```sh
GOMAXPROCS=1 GOFLAGS=-p=1 ergo check ergo/cmd/linear
GOMAXPROCS=1 GOFLAGS=-p=1 ergo build ergo/cmd/linear -o bin/linear-ergo
GOMAXPROCS=1 GOFLAGS=-p=1 ergo build ergo/cmd/linear-parity -o bin/linear-ergo-parity
bun parity/run.ts
bun parity/run.ts --launcher
bun parity/run.ts --property=1000
ergo test ergo/linear --seed 42
ergo test ergo/graphql --seed 42
ergo test ergo/memory --seed 42
```

| Folder                                | What it holds                                                                                                                                                               |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `linear/`                             | The domain: issues, selectors, writes, uploads, settings, and the contracts `Tracker`, `Reader`, `Workflow`, `Writer`, `Uploads`, `Sessions` and `Settings` with their laws |
| `credential/`                         | The API key: `Token`, and the contract `Credentials` with its laws                                                                                                          |
| `graphql/`                            | The parser of GraphQL documents                                                                                                                                             |
| `exchange/`                           | The one way to Linear's API: `Ask` sends a query, `Change` and `Raw` a mutation, with one deadline for each. It judges the answer in private, and only it makes a `Done`    |
| `claims/`                             | The only words that say a change was made, each from a `Done`                                                                                                               |
| `answer/`                             | A GraphQL answer, read as compact text while it arrives                                                                                                                     |
| `dotenv/`                             | The `.env` files of the working directory                                                                                                                                   |
| `memory/`                             | The domain's contracts over snapshots; `ergo test` runs their laws here                                                                                                     |
| `graphqlhttp/`, `uploadhttp/`         | The domain's contracts over Linear's GraphQL API and its upload host                                                                                                        |
| `tokenfile/`, `tomlconfig/`, `files/` | The key file, the TOML settings, and saved downloads                                                                                                                        |
| `commandline/`                        | Command lines and help, for any command tree                                                                                                                                |
| `cli/`                                | linear's commands: what each reads, prints and exits with                                                                                                                   |
| `cmd/linear/`                         | The binary: the only place that chooses live providers                                                                                                                      |
| `cmd/linear-parity/`                  | The same program for the offline fake                                                                                                                                       |

This folder is one module (`ergo.mod`) and needs nothing outside it to build.
`MEASURE.md` compares it with the TypeScript original; `GAPS.md` lists what the
compiler could not do for it.

A command that changes something cannot skip the check of the answer. The network is
private to `exchange.Line`; a `graphql.Mutation` is no `graphql.Query`, so only
`exchange.Change` sends one. It gives an `exchange.Done`, or for a document a person wrote an
`exchange.Told`. Both, the answer and the judge are private to `exchange`, so no other package can
make one or judge an answer nobody sent, and the `Writer` contract returns nothing else. Only
`claims.Text` has words like `Created`, and it takes a `Done`; `parity/writes.ts` reads the source
and fails when another package's text claims a change or opens an exchange of its own. Each command states in `cli/arguments.ergo`
whether it `Reads` or `Changes`; one that `Reads` runs without a `Writer`.
`parity/writes.ts` crosses every command that `Changes` with every kind of answer.

`credential` owns token construction; `tokenfile` the file-before-environment rule;
`dotenv` the environment-before-`.env` rule. `graphqlhttp` implements the
tracker over a captured HTTP provider; `memory` holds snapshots. `cli` prints
the process contract. Only `cmd/` selects providers. Domain absence is an Ergo
`Option`; JSON omission is chosen only at the output boundary.

L1–L3 implement non-interactive reads, flag-driven writes and raw GraphQL. Read
planning has no Writer capability. The create machine validates team, title and
description in order. The GraphQL parser classifies operation definitions, not
words in strings or comments; it also parses type-system definitions. Nesting
above 128 is a typed syntax refusal. Query files resolve under the real working
directory after symlinks; `cli.Workspace` names that directory and resolves a
path, and file reads use the replaceable `fs.Files` capability. Memory writes
record domain mutations; the native parity gate exercises the HTTP provider.

L4 downloads uploads (`file download`, `issue files --download`). `linear`
declares the `Uploads` contract and the `UploadURL` brand: only `ParseUploadURL`
makes one, and each names the upload origin. `uploadhttp` reads an upload over a
std `http.Remote` that only `main` builds, under its origin and redirect policy
(production: any origin, one redirect; parity: the two loopback origins). The
token is an `http.Credential` of the upload origin, so a redirect target never
gets it. `files` chooses safe, unique names and saves under `--output-dir`.

L5 asks a person with std `prompt` on std `term`: `auth` (a secret prompt, then
`open` on the key page), and `--interactive` on `issue view`, `issue start` and
`issue create`. `linear.Sessions` checks a pasted key before
`credential.Credentials.Save` keeps it 0600 (law `SavedIsLoaded`). Interactive
create feeds the create machine in its order, each input from its flag or from
a prompt. Prompts draw on standard error; with no terminal they fail
`prompt.NotInteractive`. Only `main` binds `term.NewHost()`, `io.NewErrors()`
and `exec.NewHost()`; the parity entry binds an empty `exec.Script`, so it
never starts `open`. Tests in `cli` play scripted keys.

L6 reads `linear.Settings` (the default team of `issue create`) from TOML with
std `toml`: `./.linear.toml`, else `./linear.toml`, else
`~/.config/linear/config.toml`; the first file that is there counts, and a bad
one is a `ConfigError` (law `ProjectFileFirst` in `tomlconfig`). The file's
`team_id` key is the record field `Team_id`, because the derived codec lowers
only leading capitals. `main` reads the working directory with std
`os.Process.Getwd`. No package imports Go.

Use an explicit private GOPATH/GOMODCACHE as well as GOCACHE for isolated HOME
builds. Clean a private read-only module cache with Go's `clean -modcache`, not
permission changes. Installed-command linking remains the owner's action.
`bin/linear` runs this program for every command; see `parity/routing.md`.
`bun run build` builds `linear-ergo` and `linear-ergo-parity` with the compiler
from `ERGO` (or PATH). The offline gate runs the production binary only for the
origin-free `--version` check.

`cli/arguments.ergo` declares the command tree: each command's text, arguments,
flags and examples. Package `commandline` reads a command line against it and
prints its help, with the original's rules and texts: flags at any place,
`--no-x`, short clusters, near-miss suggestions, and the selected command's help
before a usage error. A flag given twice is refused, not taken last. Std `flag`
has other rules and texts, so it is not used.

Effect service tags and layers are replaced by operation types and contexts;
runtime schema classes by checked records and derived codecs; tagged errors by
typed failures and a total catch. The SDK's lazy object fetches are not copied:
each read selects only its needed fields. `measure.sh` measures both programs and
writes `MEASURE.md`.
