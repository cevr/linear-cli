# Rows for Ergo

What this climb found that is not this program's to fix. Each has its smallest program beside it; measure them all with
`bun bench/rows/run.ts` (offline; `ERGO` and `ERGO_STD` name the compiler and its library). Numbers are instructions
retired on darwin/arm64, median of 9, at the pin in `ergo-toolchain.json`. An empty native program is 13.2 M, so read
what is above it.

| Row                                           | Class               | Input                                                           |                                Native, M |                                       Go route, M | What it says                                                                                                                                                             | What would do                                                                                 |
| --------------------------------------------- | ------------------- | --------------------------------------------------------------- | ---------------------------------------: | ------------------------------------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| `encode-is-quadratic`                         | std                 | `json.Encode` of 5,000 / 20,000 small rows                      |                           1,289 / 19,458 |                                           22 / 35 | four times the rows cost fifteen times the work: the text is copied on each string                                                                                       | std's writer appends in place, one append a statement, or the compiler fixes `chained-append` |
| `chained-append`                              | compiler, lint      | 80,000 pairs of appends, chained / one each                     |                               9,464 / 95 |                                           23 / 23 | `t.out = t.out.AppendString(a).AppendString(b)` copies the whole buffer each time                                                                                        | see that the first append's result is the only reference, as for one append                   |
| `cursor-by-mut`                               | std, compiler       | `json.Decode` of 1,000 rows of 285 bytes / the text only        |                                 247 / 15 |                                           29 / 18 | 813 instructions a byte decoded, 38 on the Go route: the cursor is a record passed by `mut` for each byte                                                                | std's reader keeps its place in local names and scans runs                                    |
| `mut-record-call`                             | compiler            | 1,000,000 calls through `mut` / a local name                    |                               318 / 35.5 |                                           27 / 24 | 283 instructions more a call for `c.At = c.At + 1` when the record also holds a string                                                                                   | pass its address: no copy, no count of the string                                             |
| `frame-slots` (`mut-record-call plain`)       | compiler            | a loop of 1,000,000 additions                                   |                                     35.5 |                                              24.2 | 22 instructions a turn against 7: names live in the frame. In `linear`, 27% of all native instructions are loads and stores of it                                        | registers for local names                                                                     |
| `word-load`                                   | compiler            | 125,000 words of eight bytes from a string / none               |                              47.6 / 15.3 |                                       22.2 / 17.1 | 259 instructions a word: eight checked byte loads                                                                                                                        | one check and one unaligned load, or `strings` with a word read and an index of any of a set  |
| `record-decoder-size`                         | compiler            | a decoder of 1 / 16 nullable record fields, bytes               |                        361,858 / 588,466 |                             1,827,026 / 1,843,538 | 15,107 bytes of code a field                                                                                                                                             | one decoder that reads a table of fields                                                      |
| `start-binds`                                 | compiler            | `func main() {}`                                                |                                     13.2 |                                              17.1 | a C program that only names the same 82 imported symbols costs 13.3, an empty one 8.5: the whole cost of start is binding                                                | import only what the program reaches, or bind on first use                                    |
| `string-slice`                                | std, compiler       | 100,000 looks at two bytes, by slice / by byte                  |    51.4 / 18.6; 100,019 / 21 allocations |                                       18.4 / 18.1 | each `s[i:j]` is an allocation. `strings.LastIndex` slices at every place and `strings.EqualFold` twice a character: 194 of the 2,005 allocations of `linear issue list` | a view of a string by value, or comparing in place in std                                     |
| `start-constants`                             | compiler            | a 256-byte table from six constant pieces / one literal         |                       42 / 4 allocations |                                       16.8 / 16.8 | a package-level value of constants is computed at every start                                                                                                            | compute it when compiling                                                                     |
| `split-characters`                            | lint, std           | 500 cuts of a 90-byte text by `strings.Split(s, "")` / by slice | 73.1 / 14.0; 114,506 / 1,006 allocations |                                       20.9 / 17.0 | a list with a string for each character                                                                                                                                  | iterate the string; a lint names `strings.Split(x, "")`                                       |
| `list-in-record`                              | compiler (Go route) | 2,000 steps of a reader whose record holds its list / beside it |                              16.0 / 15.3 |                          90.3 / 18.4; 52 / 3.2 MB | `T{..x, at: n}` copies the list on the Go route at every step; the native route shares it                                                                                | share a list that nothing changes                                                             |
| `builder-in-record`                           | compiler            | 16 texts of 64 KB, builder in a record / a local name           |                              15.8 / 14.5 |                         18.4 / 17.6; 5.2 / 4.1 MB | taking the text of a builder in a record copies it                                                                                                                       | move it                                                                                       |
| `continue-poll`                               | compiler (Go route) | 5,000,000 turns with `continue` / with `else`                   |                            1,943 / 1,946 |                                     147.9 / 133.1 | each `continue` has its own poll. On the native route the input is the cost: `mut-record-call`, 5,000,000 bytes                                                          | poll once, at the end of the loop                                                             |
| `optional-boxes`                              | compiler (Go route) | 50 rows of 7 `json.Optional[string]` / `string`                 |      20.3 / 21.2; 4,519 allocations each |                                       18.7 / 17.2 | an optional is a boxed interface; the native route has none                                                                                                              | a flag and a value                                                                            |
| `codec-both-ways`                             | compiler            | `json.Encode` of one record of 8 fields, bytes                  |                 395,602 (empty: 170,258) |                      1,861,330 (empty: 1,642,674) | a type that is only written also gets its reader                                                                                                                         | make the reader and the writer apart                                                          |
| `http-weight`                                 | std                 | a program that can make a client / cannot, bytes                |                        428,898 / 187,154 | 5,888,658 / 1,659,458, and 36.7 / 17.0 M at start | Go's `net/http` and TLS start whether they are used or not; the native route has no TLS yet                                                                              | the native route; `http.AnyStatus`, so that no list of 500 is made                            |
| `redacted-weight`                             | std (Go route)      | a program with / without `config.NewRedacted`, bytes            |                        170,498 / 170,418 |                             2,034,658 / 1,642,770 | it brings in `log/slog` and `encoding/json/v2`                                                                                                                           | give `Redacted` no log value of its own                                                       |
| `heap-floor` (`start-binds`, with `GOGC=100`) | compiler (Go route) | `func main() {}`                                                |                                          |                                       17.1 / 16.7 | the runtime reserves 16 MiB at start (never touched: the footprint moves 0.1 MB)                                                                                         | a floor on the pace, with no reservation                                                      |

`print-in-loop` (200 lines by `Println` / by one builder: 13.6 / 14.1 M native, 17.2 / 17.0 Go) is no cost: standard output is
buffered. It is here so that no rule is made of it. `list-in-record` as a lint rule would be for the Go route alone.

`go build` of what `ergo build --go-text` writes fails with "initialization cycle" when a package outside std provides
`codec.Writer` or `codec.Reader` (`bench/allocs.ts` works round it). The compiler's own Go build does not fail.

## What the local replacements prove

`ergo/compactjson` provides `codec.Reader` and `codec.Writer`, so its callers and types read as with `json`. **To be
deleted when std lands.** Native `issue view`: the writer took it from 122.8 to 62.3 M, the reader from 161.9 to 122.8 M.

## A client that does not give up: `client-deadline`

One defect of the native runtime, and one change asked of std. `bun bench/rows/client-deadline/run.ts` makes one request to a loopback server that accepts and never answers, or that sends the head and half the body and holds. The limit is 5 s, set in one of two ways. A run still waiting at 20 s is killed.

| Server         | Limit                                      | Native                 | Go route               |
| -------------- | ------------------------------------------ | ---------------------- | ---------------------- |
| never answers  | `timeout.After` around the send, as linear | killed: **the defect** | exit 1 after about 5 s |
| stops mid-body | the same                                   | killed: **the defect** | exit 1 after about 5 s |
| never answers  | the client's `http.Limits` alone           | killed, as documented  | killed, as documented  |
| stops mid-body | the same                                   | killed, as documented  | killed, as documented  |

**The defect (class runtime).** std says that the caller's scope is a client's only time limit. On the Go route that holds: `timeout.After` ends the program with "Error: The operation timed out.". On the native route it does not end a send that is blocked, so there is no way to give up at all. A native linear, from before the climbs too, waits on such a server for as long as the server likes. Wanted: a blocked native send ends when its scope does.

**The change asked for (class std).** `http.Limits` has three times, and std documents that `NewClient` and `NewNet` use only its byte budgets; the times are for `Serve`. So the other four kills are no defect. Wanted: a client that is given `IdleTimeout`, `ReadHeaderTimeout` and `ReadBodyTimeout` arms them, and a send past one fails with a reason that says which. A command line tool needs it because nobody watches over it: in a script or a CI job a silent server holds the whole job, and a program that filled in three times and got none has no sign of it. If the client is not to have them, a client's limits should be a type without the three fields.

## Lint rules, in words

1. **Two appends in one statement on a field or a `mut` name.** Holds until `chained-append` is fixed; a formatter could
   write the fix. 100x in the row above.

   ```ergo
   t.out = t.out.AppendString(a).AppendString(b) // bad

   t.out = t.out.AppendString(a) // good
   t.out = t.out.AppendString(b)
   ```

2. **A loop that appends each byte of a string it is only looking at.** Name it when the byte appended is `s[i]` and `i`
   steps by one. With other gains of the same step, `api graphql` of 1 MB went from 990 to 173 M.

   ```ergo
   for i < n && plain(s[i]) { // bad
   	out = out.Append(s[i])
   	i = i + 1
   }

   let from = i // good
   for i < n && plain(s[i]) { i = i + 1 }
   out = out.AppendString(s[from:i])
   ```

3. **A request inside a loop, or requests one after another, whose inputs do not depend on the last answer.** Name a
   call that needs a client, in a loop over a list known before it. `issue view` sent six requests and now sends one:
   271 to 145 M.

4. **`strings.Split(x, "")`**, most of all in a loop that adds the pieces up again. 73 to 14 M in `split-characters`.

   ```ergo
   for c in strings.Split(s, "") { text = text + c } // bad

   s[:cut] // good: find the place, then cut once
   ```
