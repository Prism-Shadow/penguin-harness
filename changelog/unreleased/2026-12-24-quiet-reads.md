# A conversation isn't drawn again because its Agent is asked again

- **Date:** 2026-12-24
- **Type:** perf
- **Scope:** `web`

[中文版](2026-12-24-quiet-reads.zh.md)

Each time a conversation came on screen, the app asked again which Skills and modes its Agent has, and drew the whole conversation for the question and for each answer, even when nothing had changed; the conversation that was left was drawn along with it. Now it is drawn only when the answer says something new. Newly installed Skills and modes appear as before.
