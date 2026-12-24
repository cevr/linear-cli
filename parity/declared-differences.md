# Declared differences

These are the plan's approved limits, not automatic exclusions of failing cases.

- Effect CLI `--wizard`, `--completions`, and `--log-level` are not ported, so help
  has no lines for them and its global flags stand closer together. All other help
  and usage-error text is the original's.
- `--version` and the first line of help give this package's version, not the
  original's 0.6.0.
- For a query file that cannot be read the port names the step that reads it. The
  original does so on Linux; on macOS its runtime names the step before
  (`FileSystem.realPath`).
- Text after `Invalid GraphQL document: ` is the port parser's diagnostic.
- JSON escapes U+2028 and U+2029. Record keys otherwise retain construction order.
- Human table width is measured in UTF-16 units, matching JavaScript.
- The native client sends smaller documents and may make fewer requests; semantic
  mutation inputs, output and token reach must still agree.

Downloads (L4):

- Upload URLs are parsed as WHATWG parses a special HTTPS URL, as the
  original's `URL.parse` does: outer C0/space and inner tab/CR/LF removed,
  scheme case, slash/backslash runs, empty user information (`@`, `:@`), host
  escapes, case and UTS #46 mapping (`parity/upload-host.ts` generates the
  host table from the original's parser and checks it), default port with
  leading zeros, dot segments and the path/query/fragment encode sets. The
  printed URL equals the original's `href`.
- Refused although the original accepts them, owner-approved q101:
  non-empty user information (`u@`, `u:p@`, `@@`, `::@`) and any port other
  than 443. Neither may widen the origin to which the upload credential
  belongs. The property checks that the port prints exactly the original's
  refusal line for each such input, with status 1 and no file.
- A `%` that starts no escape stays in the printed URL, as in the original.
  Since the S-target std unit, std http sends a URL request's WHATWG target
  as given, so the port sends the same request target as the original (the
  `%25` and `|` re-escape differences of the earlier pin are gone). The
  fragment is never sent. The offline comparison checks bytes, files and
  status, not the target on the wire; std http's own property checks the wire.
- The original follows one redirect and sends no token on it. The port follows one
  redirect through the std http network policy; the token is a credential of the
  upload origin, so a redirect back to that origin carries it and any other origin
  does not. A second redirect is `Linear API Error: Download failed: more than 1
  redirect for URL`, where the original reports the redirect's HTTP status.
- A response body is held in memory up to 64 MiB (67,108,864 bytes); a larger one
  is a `Download failed` API error. The original has no limit.
- Transport failure and `File Error:` texts are the port's own; the prefix and
  exit status 1 are kept.

Prompts and auth (L5):

- Prompts are std `prompt` machines on std `term`. They draw on standard error,
  so standard output holds only the result; the original draws on standard
  output. Frames, colors and key handling are std's: Escape, Ctrl-C and Ctrl-D
  cancel (`Cancelled`, status 1).
- A prompt needs a terminal on standard input. With none, the port fails with
  `Invalid input: prompts need a terminal on standard input` and status 1. The
  original reads keys from the pipe and, at its end, exits 130 with no error line
  (cases `view-interactive-no-terminal`, `create-interactive-no-terminal`).
  **Owner-approved exception to q95: q99** (2026-11-10, pilot decisions.md).
  Round 2 proceeds on the orchestrator's instruction to retain this exception;
  this is not byte/status equality with TS.
- An issue choice shows `ID: title - state` on every line; the original shows
  the state only for the highlighted line.
- Interactive create feeds the create machine in its order (team, title,
  description). A rejected title stops before the description is asked; the
  original asks the description and then rejects the title.
- `auth` trims the pasted key before it checks it (the original checks the
  untrimmed key and saves it trimmed). An empty key is
  `Invalid input: API key cannot be empty`. The key is saved only after Linear
  accepts it, 0600, as the original does. The parity entry never starts `open`.

Config files (L6):

- The files, their order (`./.linear.toml`, `./linear.toml`, then
  `~/.config/linear/config.toml`; the first that is there counts) and the
  `team_id` key are the original's. TOML is std `toml` (TOML 1.0).
- After `Failed to parse PATH: ` and `Invalid Linear config in PATH: ` the text
  is the port's (`line 1, key team_id: unclosed string`;
  `expected a string at team_id`); the prefix, the path and status 1 are kept.
  **Owner-approved suffix exception to q95: q99** (2026-11-10, pilot decisions.md).
  Round 2 retains only these TOML diagnostic suffix differences, not raw-query
  variables or workspace-file errors.
- Unknown keys are skipped, as the original's schema does.

The launcher is described in `routing.md`. No installed command is changed
by this branch.
