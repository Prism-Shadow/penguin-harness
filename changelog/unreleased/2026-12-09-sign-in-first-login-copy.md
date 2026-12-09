# The sign-in page says where the first-login link is in one sentence

- **Date:** 2026-12-09
- **Type:** fix
- **Scope:** `web`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-09-sign-in-first-login-copy.zh.md)

The two long paragraphs under the sign-in form are now one sentence: "To sign in for the first
time, open the sign-in link shown in the **console window**." The password rescue moved behind a
**Forgot your password?** fold, collapsed by default. Opened, it says how the admin resets the
password with `penguin server reset-admin-password`, shown on its own line with a copy button, and
that other accounts ask the admin. The desktop app's window shows "Restart the PenguinHarness
desktop app to sign in automatically." instead, because the desktop app prints no link.
