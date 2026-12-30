# The safety policy says in plain words which commands it stops

- **Date:** 2026-12-25
- **Type:** feat
- **Scope:** `project`, `web`

[中文](2026-12-25-safety-policy-sentences.zh.md)

A Project's safety policy used to list its rules as search patterns with English notes. Each default rule is now a sentence with an example and a switch, grouped into files and disks, pushing and publishing, and Windows. Each row says whether a match is refused or asks first, and the "?" after a rule shows the name that a request for approval gives and its pattern, to members too. While the policy is off, the rules are dimmed and can still be read.

A rule's switch now takes effect at once; before, it waited for Save. Save shows only while something waits for it: an edited, added or deleted rule, or a setting in the Project's file that could not be read or is not known. If the server refuses a change because of one rule's pattern, that rule says so in its row. Escape in a rule you have changed asks before it drops the change. The rules themselves are unchanged and stop the same commands as before.
