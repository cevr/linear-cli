# Measured commands

The fixed work of this program's benchmark. Inputs are files of this repository
(`bench/commands.ts` makes the fake's world and the 1 MB answer; `parity/fake-linear.ts` serves
them on loopback). No command reads a clock or another host. The digest is SHA-256 of standard
output, a zero byte, and standard error; both build routes print the same bytes.

| Name         | Command                                                              | Input                                                                 | Exit | Output digest                                                      |
| ------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------- | ---: | ------------------------------------------------------------------ |
| help         | `linear --help`                                                      | none                                                                  |    0 | `887b056b60bf23b68a52afa74562ea072ac19bbac57610ef24a4a467d5403e40` |
| issue-list   | `linear issue list --limit 50 --json`                                | `benchWorld()`: 50 issues                                             |    0 | `2c73a41e9f389334b04e830a7ee43fd65d299d427e70f7ce24eb57c162cc9b40` |
| issue-view   | `linear issue view ENG-123 --comments --children --relations --json` | `benchWorld()`: 60 KB of text, 50 comments, 20 children, 10 relations |    0 | `9b49cf41fda34246d928bec76ac8100a6687726a28de09e91cfc50bcc5e4fa53` |
| issue-create | `linear issue create --team ENG --title "A new issue" --json`        | `benchWorld()`                                                        |    0 | `4405ba700f9c910be0f97e42c8d5197b3d461dddb95eecf94fa3b50759bf90a0` |
| api-graphql  | `linear api graphql --query "query { viewer { id } }"`               | `megabyte()`                                                          |    0 | `3854483560581274ef44e481d4bc5352febc331b096cd86a992b1f0b284740ec` |
| unknown      | `linear isue list`                                                   | none                                                                  |    1 | `82c5e0f2318767d570c7b7518ca227945bc9869a6d3aabd3627cb26d3fc9f879` |

`version` and `team-list` are measured beside them (`bun bench/run.ts`):
`d0b937e9aaaad3a1b8d8e82893fe3b96725fd990a12e55e21611872555165f58` and
`e846d2f99177aba30395cd636c0f8021820247bc2b60cdcdc056efa824f5abad`.
