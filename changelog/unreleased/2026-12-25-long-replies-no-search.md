# A long reply no longer slows down the words that arrive

- **Date:** 2026-12-25
- **Type:** perf
- **Scope:** `kit`, `web`, `ui-rules`

[中文版](2026-12-25-long-replies-no-search.zh.md)

Some of the app's styles made the browser go through the whole conversation with every word an Agent wrote. The longer the reply, the more each word cost. Those styles now look only at what stands beside them, and nothing looks different. A new UI rule, `has-around`, keeps such styles from coming back.
