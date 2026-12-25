# The join of the two climbs

Two climbs of the same program went on side by side from 8e4a22429e. Opus's log is [CLIMB.md](CLIMB.md); its head,
49100b2828, is where the join starts, because it was better on every heavy command of the native route. Neon's head is
f96f6ac4e2. Each of Neon's gains was then added alone and measured on both routes (20 interleaved runs a command; the
repeat error is 0.1 to 2% of instructions, and the counts are exact to two or three). The numbers of main and of this
head are in [results.json](results.json).

A step stays when a count of the native route improves. A step that helps the Go route alone does not.

| Step                                                                                  | From        | Before                                                         | After                                   | Kept                                                                                                               |
| ------------------------------------------------------------------------------------- | ----------- | -------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `--version`, `--help` and an unknown command are answered before any provider is made | Neon 7      | native `version` 17.61 M, 372 allocations                      | 16.56 M, 76                             | yes; 17,072 bytes more code                                                                                        |
| The text of a list is built once; a cell is cut and padded without splitting it       | Neon 8      | native `issue list` as text, 2,811 allocations                 | 2,047                                   | yes                                                                                                                |
| The text of one issue is built once                                                   | Neon 8      | native `issue view` as text, peak 3,264 KB                     | 3,408 KB                                | no: standard output is already buffered; each `Println` is no write                                                |
| The parser walks one tree; the distance of two words is kept in one row               | Neon 9      | native `unknown`, 436 allocations                              | 248                                     | yes                                                                                                                |
| Only the group and the command that are named are built                               | Neon 11, 18 | native `help`, 213 allocations                                 | 179                                     | no: 50 KB of code, and `linear --help issue list` printed other text than main. Done again, next row               |
| Every group is there, its commands only when the line names it                        | join        | 145 allocations of `unknown` with Neon's form, 4,807,954 bytes | with the next step 109, 4,790,658 bytes | yes; the law `TheBranchAnswersAsTheTree` holds it to the whole tree                                                |
| The byte table of the scanner is one literal                                          | join        | native `version`, 77 allocations                               | 40                                      | yes (`rows/start-constants`)                                                                                       |
| Help is written into one builder                                                      | Neon 14     | native `help`, 179 allocations                                 | 110                                     | yes                                                                                                                |
| The GraphQL reader passes its tokens beside its place                                 | Neon 15     | native 4,825,890 bytes, Go 9,156,978                           | 4,790,962 and 9,123,810                 | yes                                                                                                                |
| `answer.Get` keeps an index in place of the value                                     | Neon 17     | native allocations, bytes                                      | the same                                | no                                                                                                                 |
| A word of an answer (`0`, `null`, `true`) is read in place                            | join        | native `api graphql`, plain, 2,145 allocations                 | 770                                     | yes (`rows/string-slice`)                                                                                          |
| Answers to writes are read by `compactjson` too                                       | join        | `issue create` 19.7 M                                          | 19.7 M                                  | no                                                                                                                 |
| Room for the index of an answer is made at once                                       | join        | native `issue list`, 1,960 allocations                         | 1,920                                   | no: 74 KB more on the Go route for `issue view`                                                                    |
| `.env` files are not read when the key is in the environment                          | Neon 7      | native `issue list`, 2,016 allocations                         | 1,960                                   | no: it states a second time that the environment beats a file, so the mutant `env-file-beats-environment` survived |
| The path of the `.env` files is joined once                                           | join        | native `issue list`, 2,016 allocations                         | 2,005                                   | yes                                                                                                                |

## Where both changed the same code

| What                                                 | Opus                                  | Neon                      | Kept   |
| ---------------------------------------------------- | ------------------------------------- | ------------------------- | ------ |
| The scan of an answer, native `api graphql` of 1 MB  | 133.14 M with escapes, 109.99 without | 345.57 and 155.00         | Opus's |
| The same, Go route                                   | 87.2 and 72.7                         | 108.8 and 69.9            |        |
| `issue view` in one request and its decoding, native | 60.09 M; 4,841,266 bytes              | 166.27 M; 5,915,362 bytes | Opus's |

Both ask for the issue and the first page of each connection in one request, where main sent up to six. Later pages are
asked for as before.

## What stays worse than one of the two

- Native: the binary is 34,112 bytes (0.7%) larger than Opus's, for the static answers; `api graphql` with escapes peaks
  2.1% above Neon's; 4 to 9 more page faults than Opus's on five commands.
- Go route only: the escape-free `api graphql` costs 3.7% more instructions than Neon's and peaks 3.1% higher; `issue
  create`, `team list` and escape-free `api graphql` make 68, 47 and 107 allocations more; the lists allocate about 10% more
  bytes; the binary is 132,944 bytes (1.5%) larger.

## Floors and what is left

Instructions, on the native route: an empty C program 8.2 M, an empty Ergo program 12.9, this program with an empty
`main` 16.3, `version` 16.4. So the short commands have almost nothing of their own left to give; what is left is in the rows.
