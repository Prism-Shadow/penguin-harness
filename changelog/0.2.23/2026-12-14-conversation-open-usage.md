# Opening a conversation no longer reads every conversation's usage

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `web`, `server`, `library/observability`
- **PR:** [#2207](https://github.com/Prism-Shadow/penguin-harness/pull/2207)
- **Issue:** [#2199](https://github.com/Prism-Shadow/penguin-harness/issues/2199)

[中文版](2026-12-14-conversation-open-usage.zh.md)

The chat header's cost and its details popover read the open conversation's usage row out of its Agent's whole per-Session usage list, the Cost Center's dashboard query. Each conversation open asked for that list once, and a cold page load asked twice. With 6,000 conversations and 414,000 usage records, one answer was 590 KB and blocked the server for about 450 ms, delaying the conversation's history request that was in flight at the same time.

## Details

- `GET /api/projects/:projectId/usage/sessions/:sessionId` answers `{ usage }`: the Session's lifetime row, the same row the per-Session list holds for it (child-session usage included), or `null` before its first request. It reads through the session index and answered in 3 ms at that size, where the list took about 500 ms.
- Usage queries narrowed to named Sessions read through `idx_usage_session_ts` instead of the Project's date index. This includes company mode's cost by Session.
- The header reads its own row once when a conversation opens, when a run returns to idle and when the details popover opens. A list reload or a title or activity change no longer triggers a re-read.
- On a 6,000-conversation data root, switching conversations went from 643 ms to 124 ms to first screen, and from 822 KB to 229 KB of API payload. At 20 Mbps / 40 ms it went from 1,241 ms to 204 ms. A reload went from 1,050 ms to 344 ms, and a cold page load from 1.52 MB to 0.34 MB of API payload.
- A Session on a machine that runs an older server still shows its machine's cost; see [backward compatibility](2026-12-14-backward-compatibility.md).
