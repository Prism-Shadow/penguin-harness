# Composer emphasis slants in Console and Doodle again

- **Date:** 2026-12-14
- **Type:** fix
- **Scope:** `ui`
- **PR:** [#PRNUM](https://github.com/Prism-Shadow/penguin-harness/pull/PRNUM)

[中文版](2026-12-14-composer-slant-sample.zh.md)

The composer's Markdown highlight slants emphasis only where the font is measured to slant at its upright widths. The sample it measured held Greek and Cyrillic letters, which the bundled faces lack; they fell back to a system face, and on Linux that face often ships a true italic, so Console and Doodle (in Chromium) kept emphasis upright although their own faces slant safely. The sample is now Latin letters, digits and punctuation only. Console and Doodle slant emphasis in Chromium and WebKit; emphasised Greek or Cyrillic text drawn in such a fallback face can sit a hair off the caret. A theme whose own face ships a true italic still keeps emphasis upright.
