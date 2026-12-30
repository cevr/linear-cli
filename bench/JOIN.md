# The join of the two climbs

Two climbs of the same program went on side by side from 8e4a22429e. Opus's log is [CLIMB.md](CLIMB.md); its head,
49100b2828, is where the join starts, because it was better on every heavy command of the native route. Neon's head is
f96f6ac4e2. Each of Neon's gains was then added alone and measured on both routes (20 interleaved runs a command; the
repeat error is 0.1 to 2% of instructions, and the counts are exact to two or three). The numbers of main and of this
head are in [results.json](results.json).

A step stays when a count of the native route improves. A step that helps the Go route alone does not, with one
exception made later: `no-bounds-checks-in-a-word`, under [The budgets](#the-budgets).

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

Main, both climbs and the head, built by the pinned Ergo 5b4af7e2ab and run in turn, 60 runs a command
(`--steady`). Instructions are the tenth percentile, the rest medians. Every row where the head is 0.2% or more behind
the better climb:

| Route  | Command           | Count           |   Better climb |      Head | Behind |
| ------ | ----------------- | --------------- | -------------: | --------: | -----: |
| Go     | version           | instructions, M |     Neon 38.26 |     38.34 |  +0.2% |
| Go     | help              | instructions, M |     Neon 38.33 |     38.44 |  +0.3% |
| Go     | issue-list        | instructions, M |     Neon 41.60 |     42.41 |  +2.0% |
| Go     | issue-list-text   | instructions, M |     Neon 41.26 |     41.97 |  +1.7% |
| Go     | issue-create      | instructions, M |     Neon 40.57 |     40.74 |  +0.4% |
| Go     | issue-comment     | instructions, M |     Neon 40.03 |     40.21 |  +0.5% |
| Go     | team-list         | instructions, M |     Neon 39.99 |     40.22 |  +0.6% |
| Go     | project-list      | instructions, M |     Neon 40.04 |     40.25 |  +0.5% |
| Go     | unknown           | instructions, M |     Neon 38.35 |     38.48 |  +0.3% |
| Go     | issue-create      | allocations     |      Neon 1059 |      1115 |  +5.3% |
| Go     | issue-comment     | allocations     |       Neon 903 |       935 |  +3.5% |
| Go     | api-graphql-plain | allocations     |       Neon 936 |      1046 | +11.8% |
| Go     | team-list         | allocations     |       Neon 862 |       912 |  +5.8% |
| Go     | project-list      | allocations     |       Neon 875 |       924 |  +5.6% |
| Go     | issue-list        | heap, KB        |     Neon 16831 |     16884 |  +0.3% |
| Go     | issue-list-text   | heap, KB        |     Neon 16728 |     16781 |  +0.3% |
| Go     | api-graphql-plain | heap, KB        |     Neon 17652 |     17713 |  +0.3% |
| Go     | issue-list        | peak, KB        |      Neon 4865 |      4929 |  +1.3% |
| Go     | issue-list-text   | peak, KB        |      Neon 4721 |      4801 |  +1.7% |
| Go     | issue-create      | peak, KB        |      Neon 4513 |      4561 |  +1.1% |
| Go     | api-graphql-plain | peak, KB        |      Neon 5569 |      5649 |  +1.4% |
| Go     | team-list         | peak, KB        |      Neon 4481 |      4497 |  +0.4% |
| Go     | project-list      | peak, KB        |      Neon 4497 |      4513 |  +0.4% |
| Go     | version           | page faults     |       Neon 849 |       858 |  +1.1% |
| Go     | help              | page faults     |       Neon 855 |       862 |  +0.8% |
| Go     | issue-view-help   | page faults     |       Neon 860 |       865 |  +0.6% |
| Go     | issue-list        | page faults     |       Neon 978 |       994 |  +1.6% |
| Go     | issue-list-text   | page faults     |       Neon 966 |       984 |  +1.9% |
| Go     | issue-create      | page faults     |       Neon 962 |       972 |  +1.0% |
| Go     | issue-comment     | page faults     |       Neon 951 |       960 |  +0.9% |
| Go     | issue-start-dry   | page faults     |      Opus 1004 |      1008 |  +0.4% |
| Go     | api-graphql       | page faults     |      Opus 1387 |      1390 |  +0.2% |
| Go     | api-graphql-plain | page faults     |      Neon 1013 |      1029 |  +1.6% |
| Go     | team-list         | page faults     |       Neon 948 |       961 |  +1.4% |
| Go     | project-list      | page faults     |       Neon 950 |       962 |  +1.3% |
| Go     | unknown           | page faults     |       Neon 857 |       864 |  +0.8% |
| Go     | the program       | binary, bytes   | Neon 8,990,850 | 9,124,050 |  +1.5% |
| native | help              | allocations     |        Neon 72 |        73 |  +1.4% |
| native | issue-comment     | allocations     |       Neon 785 |       811 |  +3.3% |
| native | api-graphql-plain | allocations     |       Neon 811 |       816 |  +0.6% |
| native | unknown           | allocations     |       Neon 107 |       108 |  +0.9% |
| native | issue-view-text   | heap, KB        |      Opus 5012 |      5028 |  +0.3% |
| native | api-graphql       | heap, KB        |      Neon 7036 |      7156 |  +1.7% |
| native | api-graphql-plain | heap, KB        |      Opus 6896 |      6952 |  +0.8% |
| native | issue-list-text   | peak, KB        |      Opus 2272 |      2304 |  +1.4% |
| native | issue-view        | peak, KB        |      Opus 3408 |      3424 |  +0.5% |
| native | api-graphql       | peak, KB        |      Neon 5456 |      5568 |  +2.1% |
| native | issue-list        | page faults     |       Opus 420 |       422 |  +0.5% |
| native | issue-list-text   | page faults     |       Opus 417 |       419 |  +0.5% |
| native | issue-view-text   | page faults     |       Opus 491 |       493 |  +0.4% |
| native | issue-view        | page faults     |       Opus 502 |       504 |  +0.4% |
| native | issue-create      | page faults     |       Opus 411 |       414 |  +0.7% |
| native | the program       | binary, bytes   | Opus 4,756,226 | 4,790,722 |  +0.7% |

The row that was the farthest behind, the escape-free answer on the Go route (4.0% more instructions than Neon's), is
now ahead of both climbs: three more steps of the scanner took it from 72.1 to 68.0 M (`value-after-its-colon`,
`first-key-with-its-brace`, `no-bounds-checks-in-a-word`). Building only the named issue command,
Neon 18, took 16 or 17 allocations from the issue commands. Why the others cannot have both, with the count of
`bench/mutants.ts` when the step is undone:

- **The lists and the binary, Go route.** Opus's reading of values by their place (`values-by-place`) costs `issue list`
  0.4 M instructions, 2 page faults and 133,440 bytes of program on the Go route. It saves the native route
  7.5 M of 37.4 M and 34,064 bytes, and the Go route 400 allocations of 1,531. Neon's build has no such reader; its native
  `issue list` costs 43.8 M, and the head's 29.8. One source serves both routes, so the step is in or out for both.
- **Strings written in runs** (`strings-written-in-runs`) costs the Go route 0.2 M and 66,800 bytes, and the native route
  36,016 bytes. It takes native `issue view` from 120.8 to 59.5 M.
- **Allocations of short commands, Go route.** A profile of `team list` shows 19 of the 50 in the index that
  `values-by-place` makes of an answer. Most of the rest open the `.env` files: the head asks dotenv each time, and
  Neon's build skipped them when the environment held the key. Skipping them was tried again and taken out: it states a
  second time that the environment comes first, and then the parity mutant `env-file-beats-environment` is not found.
- **Allocations and peak of the escape-free answer, Go route.** The scanner keeps its state in local names while it reads a
  part, and the Go route copies the three lists once a part: 75 of the 110. That is what makes the loop cheaper than
  Neon's. The peak is 5 pages of 16 KB.
- **Native `api graphql`, peak.** 7 pages of 16 KB above Neon's, for 128.5 M instructions where Neon's takes over 340.
- **Page faults and peaks of a page or a few.** They follow the size of the program and where the linker puts it; no step
  was found to undo.

## What stands above main

The same runs, every count that is 0.2% or more above main (8e4a22429e):

| Route  | Command         | Count           |      Main |      Head | Above |
| ------ | --------------- | --------------- | --------: | --------: | ----: |
| Go     | issue-list      | instructions, M |     42.08 |     42.41 | +0.8% |
| Go     | issue-list-text | instructions, M |     41.85 |     41.97 | +0.3% |
| Go     | issue-create    | instructions, M |     40.66 |     40.74 | +0.2% |
| Go     | issue-comment   | instructions, M |     40.08 |     40.21 | +0.3% |
| Go     | team-list       | instructions, M |     40.08 |     40.22 | +0.3% |
| Go     | project-list    | instructions, M |     40.06 |     40.25 | +0.5% |
| Go     | help            | peak, KB        |      4337 |      4353 | +0.4% |
| Go     | issue-view-help | peak, KB        |      4337 |      4353 | +0.4% |
| Go     | issue-list      | peak, KB        |      4897 |      4929 | +0.7% |
| Go     | team-list       | peak, KB        |      4481 |      4497 | +0.4% |
| Go     | project-list    | peak, KB        |      4481 |      4513 | +0.7% |
| Go     | unknown         | peak, KB        |      4337 |      4353 | +0.4% |
| Go     | issue-list      | page faults     |       981 |       994 | +1.3% |
| Go     | issue-list-text | page faults     |       972 |       984 | +1.2% |
| Go     | issue-create    | page faults     |       964 |       972 | +0.8% |
| Go     | issue-comment   | page faults     |       951 |       960 | +0.9% |
| Go     | team-list       | page faults     |       950 |       961 | +1.2% |
| Go     | project-list    | page faults     |       952 |       962 | +1.1% |
| Go     | the program     | binary, bytes   | 8,905,954 | 9,124,050 | +2.4% |
| native | issue-view-text | heap, KB        |      4912 |      5028 | +2.4% |
| native | issue-create    | page faults     |       409 |       414 | +1.2% |
| native | issue-comment   | page faults     |       392 |       394 | +0.5% |
| native | the program     | binary, bytes   | 4,686,530 | 4,790,722 | +2.2% |

What each pays for:

- **The program is larger.** Go: `values-by-place` 133,440 bytes and `strings-written-in-runs` 66,800, together 92% of the
  218,096. Native: `strings-written-in-runs` 36,016 and `one-request-for-an-issue` 16,784, while `values-by-place` gives
  34,064 back; the rest is spread over the other steps and was not traced. They buy native `issue list` 47.4 to 29.8 M
  instructions and `issue view` 270.8 to 59.5, on Go 71.6 to 49.5, and one request where main sent up to six.
- **Instructions of short commands and lists, Go route.** `values-by-place` alone is 0.4 M on the lists and 0.1 M on
  `team list`: the index of the answer is made first, and a small answer does not earn it back on this route. On the native
  route it does, on each command the mutant script tries.
- **Page faults.** More program to map: 8 to 13 on the Go route, 2 to 5 on the native.
- **Peak, Go route.** One or two pages of 16 KB. Single runs of one program spread over about 25 pages, so in other series
  some of these are not above main. With one processor the spread falls to about 10 pages.
- **Heap of native `issue view` as text.** The one answer holds all the connections at once, where main read them one
  after another. The peak of the process is not above main.

## The budgets

[budgets.json](budgets.json) holds the head on both routes, for the pinned Ergo and for 33fea08dd8, to instructions,
allocations, peak, page faults and the size of the program. An Ergo without a budget is refused: measure one with
`bench/budgets.ts`.

- Instructions are judged by the minimum of the runs, 20 of them, with Go on one thread: other load only adds to them
  (interrupts, page faults, cache refills), so the least is nearest to the build's own cost. The other counts are judged by
  their tenth percentile. A command over its budget is measured again, up to four times, and its lowest counts, so the
  minimum is of up to 100 runs.
- The limits for instructions were measured by the tenth percentile and did not move with the change to the minimum. In five
  series of an earlier build the minimum was 0.02 to 0.14% below the tenth percentile, so a rise has that much more room.
- `measured` is the median of 20 series, taken with other load on the machine. `spread` is the farthest series from it,
  and `margin` twice that, or a floor where the spread is less, or what the first budgets leave. Both stand in every row.
- No limit is above the first budgets' (60b814c). [budgets-base.json](budgets-base.json) keeps those, `run.ts --budget` and
  `mutants.ts` refuse a `budgets.json` that goes above one or drops one, and `bun bench/budgets.ts --check` names each.
  Limits are compared as whole numbers. The first budgets named no Ergo, so they bind each one. Four native limits of
  page faults, one above by 3 and three by 1, were lowered to them: `issue list` 422 for both Ergos, and for
  33fea08dd8 `issue create` 416 and `issue comment` 396.
- The native rows changed measure too. Before, they held the median of the page faults of six commands. Now each count but
  instructions is judged by its tenth percentile, which is never above the median, and instructions, which had no native
  budget, by their minimum.
- The rows above are the offline entry's (`ergo/cmd/linear-parity`). What ships is `ergo/cmd/linear`, which also links what
  `linear auth` opens the browser with: 101,968 bytes and about 2% more instructions for a command that never uses it. So
  it has rows of its own, named `shipped`: its size and the four commands that send nothing, by the same rule, with the
  pinned Ergo. They are no limit for the offline entry, and no offline limit moved for them. Their first limits are frozen in
  budgets-base.json too. `bun run install:check` holds the `linear` on PATH to them and its offline twin to the Go rows.
- **Over budget: native `issue create` with 33fea08dd8.** The head takes 418 page faults and the limit is 416, so
  `run.ts --budget=native` exits 1 there. Main takes 414 with that Ergo and 409 with the pinned one, and the head 414 with the
  pinned one: the climbs and the newer Ergo each add 4 or 5. The limit stays, so the row's margin is below 0.
- The Go budgets before these held a median with all threads. The unchanged head failed them 2 times in 10. They moved to
  the steadier count; as a share of main, three of the six peaks have a wider limit now (`team list` 2.9% above main, before
  0.3%), and each limit in bytes is lower.
- Time and heap bytes are measured and have no budget: time moves with the load.

`bench/mutants.ts` undoes each step of both climbs in a copy and wants a budget to fail, and exits 1 when one does not.
All 22 are caught on at least one route. Four are caught on one route only:

| Step                         | Not caught on | Why                                                                                                                                                                                |
| ---------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-bounds-checks-in-a-word` | native        | it helps the Go route alone, by 2.4 and 3.2%, and costs the native 0.8 and 0.6% of the two large answers; without it the Go route falls behind Neon's again on the escape-free one |
| `one-group-for-a-line`       | Go            | one allocation, which is the margin; native finds it in 7 rows                                                                                                                     |
| `words-read-in-place`        | Go            | no allocation less there; native finds it in 4 rows                                                                                                                                |
| `env-path-joined-once`       | Go            | no allocation less, and instructions within their spread; native finds it in 6 rows                                                                                                |

[DISTANCE.md](DISTANCE.md) has main against the head by command and dimension.

## Floors and what is left

Instructions, on the native route: an empty C program 8.2 M, an empty Ergo program 12.9, this program with an empty
`main` 16.3, `version` 16.4. So the short commands have almost nothing of their own left to give; what is left is in the rows.
