---
"@cvr/linear": minor
---

A change is told as made only when Linear's answer proves it. Before, `issue start` said `Started` even when Linear answered `success: false`.

- When Linear refuses a change, the command exits 1 and says so.
- When nobody can say what became of a change (no answer, half an answer, a server error), the command exits 1 and says that the change may or may not have been made and that it was not retried.
- `api graphql` always prints Linear's answer to a mutation. It exits 1 when a change was refused or may not have been made, and names what became of each one.
- A request that gets no answer ends after 120 seconds.
- `LINEAR_API_KEY` is read from `.env` files in the working directory again.
