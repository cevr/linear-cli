# Measured commands

The fixed work of this program's benchmark. Inputs are files of this repository
(`bench/commands.ts` makes the fake's world and the 1 MB answers; `parity/fake-linear.ts` serves
them on loopback). No command reads a clock or another host. The digest is SHA-256 of standard
output, a zero byte, and standard error; both build routes print the same bytes, and so do the
builds before and after the climb. Measure with `bun bench/run.ts NAME=PATH ...`, which stops when
two builds print different bytes.

| Name              | Command                                                              | Input                                                                 | Requests | Exit | Output digest                                                      |
| ----------------- | -------------------------------------------------------------------- | --------------------------------------------------------------------- | -------: | ---: | ------------------------------------------------------------------ |
| version           | `linear --version`                                                   | none                                                                  |        0 |    0 | `d0b937e9aaaad3a1b8d8e82893fe3b96725fd990a12e55e21611872555165f58` |
| help              | `linear --help`                                                      | none                                                                  |        0 |    0 | `887b056b60bf23b68a52afa74562ea072ac19bbac57610ef24a4a467d5403e40` |
| issue-view-help   | `linear issue view --help`                                           | none                                                                  |        0 |    0 | `1c7568162c16bee342fa205aed875126266a216e0adc26af70b7f7cebbeb5bfc` |
| issue-list        | `linear issue list --limit 50 --json`                                | `benchWorld()`: 50 issues                                             |        1 |    0 | `2c73a41e9f389334b04e830a7ee43fd65d299d427e70f7ce24eb57c162cc9b40` |
| issue-list-text   | `linear issue list --limit 50`                                       | the same                                                              |        1 |    0 | `96783b28acc98ec7762647b71bc49f1668e2a20b890d6860e7884b98564b51ba` |
| issue-view-text   | `linear issue view ENG-123 --comments --children --relations`        | `benchWorld()`: 60 KB of text, 50 comments, 20 children, 10 relations |        1 |    0 | `560de859e5d54fda89a6bfb7181c94cdfa09a97bb86ec46c93527f7f8271f906` |
| issue-view        | `linear issue view ENG-123 --comments --children --relations --json` | the same                                                              |        1 |    0 | `9b49cf41fda34246d928bec76ac8100a6687726a28de09e91cfc50bcc5e4fa53` |
| issue-create      | `linear issue create --team ENG --title "A new issue" --json`        | `benchWorld()`                                                        |        2 |    0 | `4405ba700f9c910be0f97e42c8d5197b3d461dddb95eecf94fa3b50759bf90a0` |
| issue-comment     | `linear issue comment ENG-123 --body Ready --json`                   | `benchWorld()`                                                        |        1 |    0 | `c57b2f686fd244778a7f7791e70ffefc49800a0edbf0a00f87af3cf732fdbbae` |
| issue-start-dry   | `linear issue start ENG-123 --dry-run`                               | `benchWorld()`                                                        |        2 |    0 | `5187d1d716aa237699920f2a744e919faac1281667f3a1767beeb07966231e08` |
| api-graphql       | `linear api graphql --query "query { viewer { id } }"`               | `megabyte()`: 1 MB with escapes                                       |        1 |    0 | `3854483560581274ef44e481d4bc5352febc331b096cd86a992b1f0b284740ec` |
| api-graphql-plain | `linear api graphql --query "query { viewer { id } }"`               | `plainMegabyte()`: 1 MB with none                                     |        1 |    0 | `3fe7587ac8af57908eeab014f8fbbfece99175d95d4c33a2c91e1c4e0d76fd1d` |
| team-list         | `linear team list`                                                   | `benchWorld()`                                                        |        1 |    0 | `e846d2f99177aba30395cd636c0f8021820247bc2b60cdcdc056efa824f5abad` |
| project-list      | `linear project list --json`                                         | `benchWorld()`                                                        |        1 |    0 | `2a89359cc727e428278ed8cd55d895257a0dfe0a80ac11fb7f4ce56900ef2320` |
| unknown           | `linear isue list`                                                   | none                                                                  |        0 |    1 | `82c5e0f2318767d570c7b7518ca227945bc9869a6d3aabd3627cb26d3fc9f879` |

`budgets.json` beside this file holds a budget for every command here, on both routes: see [JOIN.md](JOIN.md#the-budgets).
