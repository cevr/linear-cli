# Measurements

Written by `ergo/measure.sh`. Do not edit it.

|                                                                            | Original, run by Bun | Original, compiled by Bun |    Ergo |
| -------------------------------------------------------------------------- | -------------------: | ------------------------: | ------: |
| Size on disk                                                               |             185.0 MB |                   91.8 MB |  8.6 MB |
| `--help`, wall time                                                        |             162.5 ms |                   50.7 ms |  8.3 ms |
| `--help`, peak memory                                                      |              94.7 MB |                   43.9 MB | 11.8 MB |
| `issue list --json`, wall time                                             |             166.2 ms |                   57.0 ms |  9.3 ms |
| `issue list --json`, peak memory                                           |              95.7 MB |                   45.8 MB | 13.2 MB |
| `issue view ENG-123 --comments --children --relations --json`, wall time   |             166.0 ms |                   62.1 ms | 10.3 ms |
| `issue view ENG-123 --comments --children --relations --json`, peak memory |              95.9 MB |                   46.7 MB | 13.7 MB |

- Original: the TypeScript CLI at `b3c0466` (v0.6.0). Run by Bun, its size is the Bun
  runtime (88.7 MB), its packages (96.3 MB) and its sources (78 kB). Compiled by
  Bun is what v0.6.0 made when it was installed; that also needed Bun and the packages
  at install time, which its size here leaves out.
- Ergo: the size and `--help` are the shipped binary's. The two reads use the parity
  binary, the same program with an entry that accepts the offline fake's address.
- Times and memory are the median of 20 runs, taken in turn, each through
  `/usr/bin/time -l` (maximum resident set size), whose own start is in every time.
  The reads get the same data from a fake Linear on this machine, so no network time
  is in them. Both programs print the same bytes for the two reads.
- Machine: Apple M4 Pro, macOS 27.0.1 (Darwin 27.0.0, arm64), Bun 1.4.4, Ergo 698f2c4391.
