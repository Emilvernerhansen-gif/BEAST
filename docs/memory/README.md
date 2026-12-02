# Project memory

Shared, durable memory for every agent and session. Plain files, reviewed in pull requests.

| File | Contains | Update when |
| --- | --- | --- |
| `docs/memory/STATE.md` | What exists and works now, with evidence; what is not verified | End of every task |
| `docs/memory/DECISIONS.md` | Dated decisions: context, choice, reason, how to reverse | A reversible technical decision is made |
| `docs/memory/LEARNINGS.md` | Surprises, root causes, environment quirks | Something cost time or broke unexpectedly |

Rules: facts with dates and evidence only; never write plans as if done; append rather
than rewrite history (mark entries superseded instead of deleting them).
