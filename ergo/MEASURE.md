# Measurements

Written by `ergo/measure.sh`. Do not edit it.

|                                                | Command                                                                                                                                                       |    Original, run by Bun | Original, compiled by Bun |          Ergo, Go route |          Ergo, native |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------: | ------------------------: | ----------------------: | --------------------: |
| Size, bytes                                    | `stat -f %z $P`; run by Bun: `find "$(realpath "$(which bun)")" $O/src $O/node_modules -type f -print0 \| xargs -0 stat -f %z \| awk '{s+=$1} END {print s}'` |             185,024,477 |                91,752,290 |               8,991,170 |             4,754,818 |
| Start: wall time, ms                           | `/usr/bin/time -l $P --version`                                                                                                                               |           144.4 (134.3) |               51.6 (49.7) |               8.5 (7.6) |             4.6 (4.1) |
| Start: peak memory, bytes                      | `/usr/bin/time -l $P --version`                                                                                                                               | 92,463,104 (88,801,280) |   43,122,688 (42,991,616) | 12,091,392 (11,911,168) | 3,653,632 (3,653,632) |
| Start, whole help: wall time, ms               | `/usr/bin/time -l $P --help`                                                                                                                                  |           136.1 (132.1) |               50.8 (49.6) |               8.6 (8.1) |             4.6 (4.1) |
| Start, whole help: peak memory, bytes          | `/usr/bin/time -l $P --help`                                                                                                                                  | 93,347,840 (91,996,160) |   43,876,352 (43,827,200) | 12,066,816 (11,927,552) | 3,702,784 (3,702,784) |
| List issues: wall time, ms                     | `/usr/bin/time -l $P issue list --json`                                                                                                                       |           144.7 (138.5) |               56.1 (54.2) |               9.7 (9.4) |             5.6 (5.1) |
| List issues: peak memory, bytes                | `/usr/bin/time -l $P issue list --json`                                                                                                                       | 95,199,232 (92,766,208) |   45,842,432 (45,744,128) | 13,598,720 (13,533,184) | 4,915,200 (4,915,200) |
| One issue with all details: wall time, ms      | `/usr/bin/time -l $P issue view ENG-123 --comments --children --relations --json`                                                                             |           146.2 (143.2) |               59.0 (57.3) |             10.9 (10.3) |             7.6 (7.1) |
| One issue with all details: peak memory, bytes | `/usr/bin/time -l $P issue view ENG-123 --comments --children --relations --json`                                                                             | 95,477,760 (92,307,456) |   46,710,784 (46,252,032) | 14,516,224 (14,188,544) | 5,160,960 (5,160,960) |
| Source lines, without tests                    | `git archive b3c0466 src \| tar -xOf - \| wc -l`; Ergo: `find ergo -name '*.ergo' ! -name '*_test.ergo' ! -path '*/linear-parity/*' \| xargs cat \| wc -l`    |                   2,367 |                     2,367 |                   4,840 |                 4,840 |
| Dependencies declared                          | `git show b3c0466:package.json \| jq '.dependencies \| length'`; Ergo: `grep -c require ergo/ergo.mod`                                                        |                       4 |                         4 |                       0 |                     0 |
| Packages installed for them                    | `cd $O && bun pm ls --all \| grep -c '@[0-9]'`                                                                                                                |                      10 |                        10 |                       0 |                     0 |

The Go route is what ships. The native column is `linear` too,
but only for the commands that ask nothing of Linear: its http has no TLS, no deadline and no proxy
(GAPS.md 1, 5, 7 and 12).

- `$P` is the column's program and `$O` the original's folder, both made by
  `bun parity/original.ts SCRATCH` and `bun scripts/build.ts`.
- Original: the TypeScript CLI at `b3c0466` (v0.6.0). Run by Bun, its size counts the Bun
  runtime, its packages and its sources. Compiled by Bun is what v0.6.0 made when it was
  installed; that also needed Bun and the packages then, which its size here leaves out.
- Times and memory are the median of 20 warm runs, with the minimum in brackets. The programs
  take turns, each through `/usr/bin/time -l`, whose own start is in every time.
- The two issue reads use the parity entry on both Ergo routes. They get the same data from a fake
  Linear on this machine, so no network time is in them, and all four programs print the same bytes.
- Machine: Apple M4 Pro, macOS 27.0.1 (Darwin 27.0.0, arm64), Bun 1.4.4, Ergo 5b4af7e2ab.

## A 50 MB answer

Peak memory and wall time of a command that prints one 50 MB answer from the offline fake
(`bun parity/large.ts`: median of 3 runs, one program at a time, both printing the same bytes).
`api graphql` reads the answer as it arrives and keeps its compact text once, without decoding it, so
the port needs less memory than the original for large answers too. A command that decodes its
answer, as `issue view` does, holds the text and its value together: there the port's memory
advantage holds for small answers only, until `json.DecodeStream` reads a long string in linear time
(`GAPS.md` 11).

| 50 MB answer                  | Port, peak | Original, peak | Port, time | Original, time |
| ----------------------------- | ---------- | -------------- | ---------- | -------------- |
| `api graphql`, one string     | 98 MB      | 149 MB         | 0.07 s     | 0.09 s         |
| `api graphql`, 609,756 rows   | 115 MB     | 251 MB         | 0.15 s     | 0.13 s         |
| `issue view`, one description | 249 MB     | 201 MB         | 0.17 s     | 0.14 s         |

## Agreement with the original

**814 of 1248 cases equal** in stdout, stderr, exit status, files and requests, byte for byte,
the original (`b3c0466`) and the port run side by side (`bun parity/agree.ts`). The other
434 differ only as declared in `parity/declared-differences.md`, and are named below.

| Suite                                                    |      Equal |
| -------------------------------------------------------- | ---------: |
| `bun parity/run.ts --live`                               |   75 of 82 |
| `bun parity/run.ts --live --seed=42`                     |     4 of 4 |
| `bun parity/run.ts --live --property=1000`               | 144 of 144 |
| `bun parity/run.ts --live --regressions=L0 --seed=42`    |   47 of 47 |
| `bun parity/run.ts --live --regressions=L3 --seed=42`    | 117 of 118 |
| `bun parity/run.ts --live --regressions=L4 --seed=42`    |   57 of 60 |
| `bun parity/run.ts --live --regressions=L7 --seed=42`    | 103 of 106 |
| `bun parity/run.ts --live --regressions=LUTF8 --seed=42` |   45 of 45 |
| `bun parity/run.ts --live --regressions=ENV --seed=42`   |   41 of 41 |
| `bun parity/run.ts --live --usage`                       | 181 of 601 |

- help without the lines of --wizard, --completions and --log-level (397): `repeated-flag`, `usage-0`, `usage-1`, `usage-2`, `usage-5`, `usage-7`, `usage-8`, `usage-9`, `usage-10`, `usage-11`, `usage-12`, `usage-13`, `usage-14`, `usage-15`, `usage-16`, `usage-17`, `usage-18`, `usage-19`, `usage-20`, `usage-21`, `usage-22`, `usage-24`, `usage-25`, `usage-26`, `usage-27`, `usage-28`, `usage-30`, `usage-31`, `usage-33`, `usage-34`, `usage-35`, `usage-36`, `usage-37`, `usage-39`, `usage-40`, `usage-42`, `usage-43`, `usage-44`, `usage-45`, `usage-46`, `usage-48`, `usage-49`, `usage-51`, `usage-52`, `usage-53`, `usage-54`, `usage-55`, `usage-57`, `usage-58`, `usage-60`, `usage-61`, `usage-62`, `usage-63`, `usage-64`, `usage-66`, `usage-67`, `usage-69`, `usage-70`, `usage-71`, `usage-72`, `usage-73`, `usage-75`, `usage-76`, `usage-78`, `usage-79`, `usage-80`, `usage-81`, `usage-82`, `usage-87`, `usage-88`, `usage-89`, `usage-90`, `usage-91`, `usage-92`, `usage-94`, `usage-95`, `usage-97`, `usage-98`, `usage-99`, `usage-100`, `usage-101`, `usage-106`, `usage-107`, `usage-108`, `usage-109`, `usage-110`, `usage-111`, `usage-113`, `usage-114`, `usage-116`, `usage-117`, `usage-118`, `usage-119`, `usage-120`, `usage-125`, `usage-126`, `usage-127`, `usage-128`, `usage-129`, `usage-130`, `usage-132`, `usage-133`, `usage-135`, `usage-136`, `usage-137`, `usage-138`, `usage-139`, `usage-144`, `usage-145`, `usage-146`, `usage-147`, `usage-148`, `usage-149`, `usage-150`, `usage-151`, `usage-153`, `usage-154`, `usage-156`, `usage-157`, `usage-159`, `usage-160`, `usage-162`, `usage-163`, `usage-164`, `usage-165`, `usage-166`, `usage-168`, `usage-169`, `usage-170`, `usage-171`, `usage-172`, `usage-176`, `usage-177`, `usage-178`, `usage-179`, `usage-182`, `usage-183`, `usage-186`, `usage-187`, `usage-188`, `usage-189`, `usage-190`, `usage-191`, `usage-194`, `usage-195`, `usage-196`, `usage-197`, `usage-202`, `usage-203`, `usage-206`, `usage-207`, `usage-208`, `usage-209`, `usage-212`, `usage-213`, `usage-216`, `usage-217`, `usage-218`, `usage-219`, `usage-220`, `usage-221`, `usage-224`, `usage-225`, `usage-226`, `usage-227`, `usage-232`, `usage-233`, `usage-235`, `usage-236`, `usage-238`, `usage-239`, `usage-240`, `usage-248`, `usage-249`, `usage-250`, `usage-251`, `usage-252`, `usage-253`, `usage-259`, `usage-260`, `usage-261`, `usage-262`, `usage-263`, `usage-264`, `usage-270`, `usage-271`, `usage-272`, `usage-273`, `usage-274`, `usage-275`, `usage-281`, `usage-282`, `usage-283`, `usage-284`, `usage-285`, `usage-286`, `usage-288`, `usage-289`, `usage-291`, `usage-292`, `usage-293`, `usage-294`, `usage-295`, `usage-301`, `usage-302`, `usage-303`, `usage-304`, `usage-305`, `usage-306`, `usage-312`, `usage-313`, `usage-314`, `usage-315`, `usage-316`, `usage-317`, `usage-319`, `usage-320`, `usage-322`, `usage-323`, `usage-324`, `usage-325`, `usage-326`, `usage-331`, `usage-332`, `usage-333`, `usage-334`, `usage-335`, `usage-336`, `usage-341`, `usage-342`, `usage-343`, `usage-344`, `usage-345`, `usage-346`, `usage-347`, `usage-348`, `usage-350`, `usage-351`, `usage-353`, `usage-354`, `usage-356`, `usage-357`, `usage-359`, `usage-360`, `usage-362`, `usage-363`, `usage-365`, `usage-366`, `usage-368`, `usage-369`, `usage-371`, `usage-372`, `usage-374`, `usage-375`, `usage-377`, `usage-378`, `usage-379`, `usage-380`, `usage-381`, `usage-385`, `usage-386`, `usage-387`, `usage-388`, `usage-391`, `usage-392`, `usage-395`, `usage-396`, `usage-397`, `usage-398`, `usage-399`, `usage-400`, `usage-403`, `usage-404`, `usage-405`, `usage-406`, `usage-411`, `usage-412`, `usage-413`, `usage-414`, `usage-415`, `usage-417`, `usage-418`, `usage-419`, `usage-420`, `usage-421`, `usage-422`, `usage-423`, `usage-424`, `usage-425`, `usage-426`, `usage-427`, `usage-428`, `usage-429`, `usage-430`, `usage-431`, `usage-432`, `usage-433`, `usage-434`, `usage-435`, `usage-436`, `usage-437`, `usage-438`, `usage-439`, `usage-440`, `usage-441`, `usage-442`, `usage-443`, `usage-444`, `usage-445`, `usage-447`, `usage-448`, `usage-450`, `usage-451`, `usage-452`, `usage-454`, `usage-455`, `usage-456`, `usage-457`, `usage-458`, `usage-464`, `usage-465`, `usage-466`, `usage-467`, `usage-468`, `usage-469`, `usage-475`, `usage-476`, `usage-477`, `usage-478`, `usage-479`, `usage-480`, `usage-486`, `usage-487`, `usage-488`, `usage-489`, `usage-490`, `usage-491`, `usage-492`, `usage-493`, `usage-495`, `usage-496`, `usage-498`, `usage-499`, `usage-501`, `usage-502`, `usage-505`, `usage-506`, `usage-508`, `usage-509`, `usage-510`, `usage-518`, `usage-519`, `usage-520`, `usage-521`, `usage-522`, `usage-523`, `usage-529`, `usage-530`, `usage-531`, `usage-532`, `usage-533`, `usage-534`, `usage-535`, `usage-536`, `usage-538`, `usage-539`, `usage-541`, `usage-542`, `usage-544`, `usage-545`, `usage-548`, `usage-549`, `usage-551`, `usage-552`, `usage-553`, `usage-554`, `usage-555`, `usage-560`, `usage-561`, `usage-562`, `usage-563`, `usage-564`, `usage-565`, `usage-566`, `usage-567`, `usage-569`, `usage-570`, `usage-572`, `usage-573`, `usage-575`, `usage-576`, `usage-578`, `usage-579`, `usage-581`, `usage-582`, `usage-585`, `usage-586`
- the port's own text after the prefix (5): `graphql-invalid`, `usage-537`, `usage-543`, `usage-568`, `usage-571`
- an owner-approved text (q99) (5): `view-interactive-no-terminal`, `start-interactive-no-terminal`, `create-interactive-no-terminal`, `config-malformed`, `config-invalid-type`
- macOS names another step for an unreadable query file (1): `regression-L3-file-7`
- an upload URL with user information or a port is refused (q101) (3): `regression-L4-upload-36`, `regression-L4-upload-37`, `regression-L4-upload-39`
- a raw mutation prints Linear's answer and what became of each change (3): `regression-L7-answer-null-data-mutation`, `regression-L7-answer-no-data-mutation`, `regression-L7-answer-data-500-mutation`
- the version number (20): `usage-3`, `usage-4`, `usage-6`, `usage-23`, `usage-32`, `usage-41`, `usage-50`, `usage-59`, `usage-68`, `usage-77`, `usage-96`, `usage-115`, `usage-134`, `usage-237`, `usage-290`, `usage-321`, `usage-416`, `usage-453`, `usage-507`, `usage-550`
