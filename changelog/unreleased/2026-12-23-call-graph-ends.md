# The call graph shows which agent failed and which was stopped

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `web`, `library/session`

[中文版](2026-12-23-call-graph-ends.zh.md)

In the Agents panel, every agent that no longer ran had a green check, also when its request had been refused or you had stopped it. A failed run now has the red mark and a stopped one the stop mark, with the word in its tooltip and in the list of a low panel. The main agent and each subagent show their own end: a parent that finished keeps its check beside a subagent that failed. The mark goes when the agent runs again.
