# A long code block is written without slowing the page

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `kit`, `web`

[中文版](2026-12-25-long-code-parsed-once.zh.md)

While an Agent wrote a code block, every few words sent the whole block through the Markdown parser again, so a file of a thousand lines cost more with each line. Code holds no Markdown: the parser now gets the block's first line and the code goes around it. What is drawn is the same.
