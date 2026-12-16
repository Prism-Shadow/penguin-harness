# No letter monograms: every icon and avatar falls back to its kind's glyph

- **Date:** 2026-12-08
- **Type:** feature
- **Scope:** `ui`, `web`, `organization`, `browser-automation`
- **PR:** [#2076](https://github.com/Prism-Shadow/penguin-harness/pull/2076)

[中文版](2026-12-08-no-letter-monograms.zh.md)

No surface draws a first letter on a coloured shape as an icon or an avatar any more. Each kind falls back to a glyph in the shared style, and an uploaded picture, where one exists, stays.

- **People:** an account without an avatar (the sidebar's user row, the collapsed rail, the account menu, the profile page, a channel's member list and avatar stack, a company's principal chips) is a person glyph on the foreground-coloured disc. A person's run in a company channel leads with the same glyph on its tile. `UserAvatar` no longer takes `userId` or `displayName`.
- **Apps:** an app with no glyph of its own wears the default app icon (see the [app icon style entry](2026-12-08-app-icon-style.md)), never a coloured letter.
- **Provider groups:** a user-defined provider group draws the generic cube on a tint hashed from its id, so groups stay told apart by colour.
- **Built-in browser start page:** each common site is the glyph of what it is for (a lens for the search engines, brackets for GitHub, a question mark for Stack Overflow, an open book for Wikipedia) instead of its monogram.
- **Removed:** `avatarInitial` and `AgentAvatar`'s unused `fallbackName` letter badge.

The docs' Settings and Web App pages describe the default avatar and the default app icon. The frontend skill states the rule: never render letter monograms as icons or avatars; use the default glyph for that kind.
