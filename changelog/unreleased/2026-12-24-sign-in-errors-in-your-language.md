# Sign-in errors in Models are in your language

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `web`

[中文版](2026-12-24-sign-in-errors-in-your-language.zh.md)

When you connected TokenDance, Penguin Go or ModelScope and something went wrong, some messages were always in English. Now they are in the app's language, and each says what to do next.

## Details

- If you closed the authorization page of Penguin Go or ModelScope, or your browser blocked it, you can open it again while the dialog waits.
- If a key can't be saved again, "Start again" now gets a new one instead of failing the same way.
