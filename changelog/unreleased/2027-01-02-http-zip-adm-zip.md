# Replace hand-rolled ZIP central-directory scanner with adm-zip

- **Date:** 2027-01-02
- **Type:** refactor
- **Scope:** `library/http`
- **PR:** [#2652](https://github.com/Prism-Shadow/penguin-harness/pull/2652)

[中文版](2027-01-02-http-zip-adm-zip.zh.md)

Replaced the hand-rolled EOCD and central-directory binary parser in `@prismshadow/penguin-library-http/zip-entries` (`specialEntries`) and the `fflate`-based bounded extractor in `@prismshadow/penguin-library-http/skill-import-limits` (`unzipBounded`) with `adm-zip`.

`specialEntries` now inspects ZIP64 archives (including `0xffffffff` central-directory sentinels) and fails closed with a `400` `HttpError` on corrupt or ambiguous central directories instead of silently returning an empty list.
