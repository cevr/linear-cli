---
"@cvr/linear": patch
---

`linear api graphql` reads a large answer with about 6% fewer instructions in the Go build and about 3% fewer in the native one.

What stands above the build from before the climbs (0.8.0), with the numbers in `bench/JOIN.md`:

- The program is 2.4% larger in the Go build and 2.2% in the native one. That pays for reading and writing answers without building each value first: native `issue view` costs 4.5 times fewer instructions, `issue list` 1.6.
- In the Go build `issue list --json` costs 0.8% more instructions, and the other short commands that send a request 0.2 to 0.5%.
- Short commands take up to 1.3% more page faults and peak up to 0.7% higher, one or two pages of 16 KB.
