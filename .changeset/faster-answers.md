---
"@cvr/linear": patch
---

Read and print large answers with less work: `issue view` sends one request where it sent up to six.

Short commands of the Go build may peak a few 16 KB pages higher than before: `--version` 1.0%, `issue view --help` 1.7%, an unknown command 1.0%, `team list` 1.9%, `project list --json` 3.0%, `issue create` 0.9%. Some commands of the native build take up to 2.5% more page faults. `bench/JOIN.md` has the numbers.
