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

GraphQL answers and the key (L7):

- An answer that calls itself JSON and is not, or whose `errors` is no list, exits 1
  in both; after `Linear API Error: ` the text is the port's
  (`unexpected response: HTTP 502, REASON`), where the original prints its
  runtime's `SyntaxError` or `TypeError`.
- `api graphql` prints numbers as Linear wrote them (`1.0`, 20-digit integers) and
  object keys in Linear's order; the original printed them as JavaScript holds
  them (`1`, rounded, integer-like keys first). A lone surrogate prints as U+FFFD,
  where the original prints its escape.
- An answer or `--variables` may nest 100,000 levels and a GraphQL document 12,000.
  The original has no set bound: its stack ran out between 40,000 and 45,000
  (an answer), 20,000 and 40,000 (variables), 8,000 and 12,000 (a document).
- A key with a control character inside is refused before anything is sent
  (`request failed: invalid network header`), where the original sends a DEL and
  reports HTTP 400 for the others. Status 1 in both.
- A GraphQL redirect is reported, not followed.
- The proxy variables `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` work as in the
  original. `ALL_PROXY` does not: Go's client does not read it.
- A `.env` file that cannot be opened adds nothing, silently, as in the original.
  `.env` files give only the key; the original's runtime also hands its own program
  the other variables in them, none of which it reads.

Changes (the write matrix, `parity/writes.ts`):

- A change is told as made only when Linear's answer proves it: `success` is true and
  the answer shows what the command reports. The original asks `issueUpdate` for
  `success` and does not read it, and asks `issueCreate` and `commentCreate` for no
  `success` at all: it prints `Started`, `Created` and `Comment created` for a change
  Linear answered `success: false` to. The port exits 1 with `Linear API Error: Linear
  refused the change: issueUpdate answered success false`.
- When nobody can say what became of a change (no answer, half an answer, a 3xx, 408 or
  5xx status, a `success: true` that does not show the object, an error from inside a
  change that ran), the port exits 1 and adds a line: `The change may or may not have
  been made. It was not retried: check Linear before you run it again.` The original
  prints only its error, or nothing. The error line before it is the original's.
- `issue start` reports the issue as the answer to the change shows it, and refuses to
  say `Started` when that shows another state. The original reports what it read before.
- `api graphql` sends a document as it was written and prints Linear's answer as the original
  does. For a mutation it also says what the answer proves, by its exit status and on standard
  error, where the original exits 0 for `success: false` and for a payload of null:
  - every change made (its `success` is true): exit 0;
  - a change whose `success` the document did not ask for is not judged. Standard error says
    `b: answered; success was not asked for, so its outcome is not judged`, and it does not
    touch the exit status, which is then the original's: 0 when Linear answered without errors;
  - any change refused, or one whose `success` was asked for unknown: exit 1, and a line
    `Changes: a made; b refused` of the judged ones. When some were refused and others made or
    not judged, it also says not to send the document again as it is. So a document with one
    change made and one not judged exits 0 and tells both; with one refused and one not judged
    it exits 1, because Linear refused something it was asked about;
  - an answer with errors or another HTTP status: exit 1 as in the original, with its text;
  - a field that `@skip` or `@include` leaves out is no change. When none is left, exit 0 and
    `Changes: none`.
- When the answer to a raw mutation is JSON but no plain success (errors, another HTTP status,
  no data), `api graphql` prints all of it on standard output, because it can hold the id of what
  was made. The original prints only its error there. A query's answer prints as in the original.
- A request ends after 120 seconds, a download after 360 (`Error: The operation timed
  out.`, status 1). The original waits 360 seconds for each, with that text.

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
  (`issue view`, `issue start` and `issue create` with `--interactive`, and `auth`; cases
  `view-interactive-no-terminal`, `start-interactive-no-terminal`,
  `create-interactive-no-terminal`).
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
- `auth` starts `open` with the environment of the CLI without `LINEAR_API_KEY`, the one variable
  that holds a secret of the CLI. The original passes the key on, one from `.env` too. No other
  program is started.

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
