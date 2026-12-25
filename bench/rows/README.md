# Rows for Ergo

What this climb found that is not this program's to fix. Each has its smallest program beside it; measure them all with
`bun bench/rows/run.ts` (offline; `ERGO` and `ERGO_STD` name the compiler and its library). Numbers are instructions
retired on darwin/arm64, median of 9, at the pin in `ergo-toolchain.json`. An empty native program is 13.2 M, so read
what is above it.

| Row                                     | Class          | Input                                                    |         Native, M |           Go route, M | What it says                                                                                                                      | What would do                                                                                 |
| --------------------------------------- | -------------- | -------------------------------------------------------- | ----------------: | --------------------: | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `encode-is-quadratic`                   | std            | `json.Encode` of 5,000 / 20,000 small rows               |    1,289 / 19,458 |               22 / 35 | four times the rows cost fifteen times the work: the text is copied on each string                                                | std's writer appends in place, one append a statement, or the compiler fixes `chained-append` |
| `chained-append`                        | compiler, lint | 80,000 pairs of appends, chained / one each              |        9,464 / 95 |               23 / 23 | `t.out = t.out.AppendString(a).AppendString(b)` copies the whole buffer each time                                                 | see that the first append's result is the only reference, as for one append                   |
| `cursor-by-mut`                         | std, compiler  | `json.Decode` of 1,000 rows of 285 bytes / the text only |          247 / 15 |               29 / 18 | 813 instructions a byte decoded, 38 on the Go route: the cursor is a record passed by `mut` for each byte                         | std's reader keeps its place in local names and scans runs                                    |
| `mut-record-call`                       | compiler       | 1,000,000 calls through `mut` / a local name             |        318 / 35.5 |               27 / 24 | 283 instructions more a call for `c.At = c.At + 1` when the record also holds a string                                            | pass its address: no copy, no count of the string                                             |
| `frame-slots` (`mut-record-call plain`) | compiler       | a loop of 1,000,000 additions                            |              35.5 |                  24.2 | 22 instructions a turn against 7: names live in the frame. In `linear`, 27% of all native instructions are loads and stores of it | registers for local names                                                                     |
| `word-load`                             | compiler       | 125,000 words of eight bytes from a string / none        |       47.6 / 15.3 |           22.2 / 17.1 | 259 instructions a word: eight checked byte loads                                                                                 | one check and one unaligned load, or `strings` with a word read and an index of any of a set  |
| `record-decoder-size`                   | compiler       | a decoder of 1 / 16 nullable record fields, bytes        | 361,858 / 588,466 | 1,827,026 / 1,843,538 | 15,107 bytes of code a field                                                                                                      | one decoder that reads a table of fields                                                      |
| `start-binds`                           | compiler       | `func main() {}`                                         |              13.2 |                  17.1 | a C program that only names the same 82 imported symbols costs 13.3, an empty one 8.5: the whole cost of start is binding         | import only what the program reaches, or bind on first use                                    |

`go build` of what `ergo build --go-text` writes fails with "initialization cycle" when a package outside std provides
`codec.Writer` or `codec.Reader` (`bench/allocs.ts` works round it). The compiler's own Go build does not fail.

## What the local replacements prove

`ergo/compactjson` provides `codec.Reader` and `codec.Writer`, so its callers and types read as with `json`. **To be
deleted when std lands.** Native `issue view`: the writer took it from 122.8 to 62.3 M, the reader from 161.9 to 122.8 M.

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
