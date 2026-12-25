# The climb

Instructions retired, millions, median of 10 or 20 runs against the offline fake (`bun bench/run.ts`).
Native is the target route; Go is the route that ships today. A run repeats to 1%; whole runs differ by up to 3% with
the machine, so read each beside the empty C program of its own run. The numbers of the joined head
are in `results.json`, and what came after this log is in `JOIN.md`.

| #   | Step                                                                                                                                  | Class                                         | Command                | Native before → after | Go before → after | Kept                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------- | --------------------- | ----------------- | ------------------- |
| 1   | Scan an answer in runs of text, not a byte at a time; a run of 4 KB or more is not copied                                             | program                                       | api graphql            | 990.2 → 173           | 214.3 → 98        | yes                 |
|     |                                                                                                                                       |                                               | its peak footprint, MB | 9.47 → 5.6            | 32.7 → 12.4       |                     |
| 2   | Ask for an issue and the first page of its connections in one request, not six                                                        | program                                       | issue view             | 271.4 → 144.6         | 71.6 → 49.6       | yes                 |
| 3   | Keep connection nodes as `json.Raw`, each decoded as its own type                                                                     | compiler (`record-decoder-size`)              | native size, bytes     | 5,233,010 → 4,890,098 |                   | replaced by 6       |
|     |                                                                                                                                       |                                               | issue view             | 144.6 → 164.4         |                   |                     |
| 4   | Encode a list row by row                                                                                                              | std (`encode-is-quadratic`)                   | issue list             | 43.3 → 39.2           | 42.8 → 43         | replaced by 7       |
| 5   | A reader behind `codec.Reader` that trusts compact text                                                                               | std (`cursor-by-mut`)                         | issue list             | 39.2 → 29.7           | 43 → 43.2         | replaced by 6       |
|     |                                                                                                                                       |                                               | issue view             | 164.4 → 161.9         | 55.5              |                     |
| 6   | Find where every value is in one pass; pass or find a value by its place                                                              | std (`cursor-by-mut`)                         | issue view             | 161.9 → 122.8         | 55.5 → 50.0       | yes                 |
|     |                                                                                                                                       |                                               | issue list             | 29.7 → 32.0           | 43.2 → 43.5       |                     |
| 7   | A writer behind `codec.Writer` that adds a string in runs, one append a statement                                                     | std (`encode-is-quadratic`, `chained-append`) | issue view             | 122.8 → 62.3          | 50.0 → 49.8       | yes                 |
|     |                                                                                                                                       |                                               | issue list             | 32.0 → 30.8           | 43.5 → 43.9       |                     |
| 8   | Read the first 24 bytes of a run by a table of byte classes, words after them                                                         | program, compiler (`word-load`)               | api graphql            | 172.6 → 148.9         | 98.7 → 99.0       | yes                 |
|     |                                                                                                                                       |                                               | issue view             | 62.3 → 60.0           | 49.8 → 50.2       |                     |
| 9   | Read `"key":"` and `,"` in one step of the scan                                                                                       | program                                       | api graphql            | 148.9 → 132.8         | 99.0 → 87.0       | yes                 |
| 10  | A list of one status in place of all 500 (a bound: it would change behaviour), and the token from the environment with no `.env` read | std                                           | issue create           | 20.0 → 19.5           | 41.6 → 41.6       | no: under the noise |
| 11  | Read short runs a byte at a time in the reader too                                                                                    | program                                       | issue view             | 59.7 → 60.7           | 49.8 → 50.1       | no                  |
| 12  | Return a one-piece answer with no join                                                                                                | program                                       | issue view             | 59.7 → 59.7           | 49.8 → 49.9       | no                  |
| 13  | Print the version before the command tree is built                                                                                    | program                                       | version                | 17.2 → 18.7           | 39.4 → 39.4       | no: no gain         |

Steps 11 to 13 gave under 2% on every metric, so the climb of the program stops there.

Why each was next: 1, 2, 6 and 7 were the largest cost by profile when they were taken. In step 7, printing nothing in
place of the encoded answer took `issue view` from 122.8 to 47.6, so 75 of its 123 million were `json.Encode`. Step 6
first passed the values themselves in a list: on the Go route each held a copy of the four index lists, and the peak was
17.3 MB; with places in one value it is 7.4 MB.

Steps 5 to 7 live in `ergo/compactjson`, behind the standard codec, so the types and callers read as they did with
`json`. **To be deleted when std lands.** Laws hold them to `json`: `DecodesAsStd`, `ElementsAreRead`, `EncodesAsStd`.
Step 1's scanner was also compared with main's over 400,000 random texts cut at random places, and after steps 8 and 9
over 300,000 more, on both routes: the same answer or refusal each time.

## Floors

On this machine (macOS, arm64), by the same meter:

| Program                      | Instructions, M | Peak footprint, MB | Page faults |     Bytes |
| ---------------------------- | --------------: | -----------------: | ----------: | --------: |
| Empty C                      |      8.2 to 8.7 |               1.28 |         187 |           |
| Empty Ergo, native           |            13.2 |               1.31 |         199 |   170,258 |
| Empty Ergo, Go route         |            17.1 |                3.0 |             | 1,642,674 |
| `linear --version`, native   |            17.2 |               2.03 |         334 | 4,841,266 |
| `linear --version`, Go route |            39.4 |                4.9 |         900 | 9,225,330 |

A process costs 8.2 million instructions before its first line, whatever it is written in. So on the native route
`--version` and `--help` can gain at most 2.1x, `team list` 2.2x, `issue create` 2.4x, `issue list` 3.6x,
`issue view` 7x and `api graphql` 16x more in whole-process instructions, and peak footprint 1.6x to 4.5x.
100x is not there to be had for a short command on any route. It is there only above the floor: `api graphql` cost 982
million instructions above it and now costs 125 (7.9x); `issue view` 263, now 51 (5.1x).

## What the next 10x needs

Neither start nor size moved: `--version`, `--help`, `team list`, `issue create` and the unknown command are within
noise of main, and both binaries are about 2% larger (native 4,755,058 → 4,841,266 bytes, Go 8,991,186 → 9,225,330),
which is `compactjson` beside std's codec. Peak live heap was not measured.

None of it is in this program; each is a row in `rows/README.md`.

1. The native route as the one that ships: TLS and name lookup (`ergo/GAPS.md` 1). It is 2.3x in start and 1.9x in size at once.
2. Registers: locals live in the frame, and 27% of all native instructions are loads and stores of it (`frame-slots`).
3. Std's codec in place, and std's cursor in local names (`encode-is-quadratic`, `cursor-by-mut`).
4. A word load for eight bytes of a string (`word-load`).
5. Start: bind only the imported names that are used (`start-binds`): 13.2 to about 8.8 million.
6. Size: decoders by table, not by code (`record-decoder-size`), and frame slots in one instruction (`frame-slots`).
