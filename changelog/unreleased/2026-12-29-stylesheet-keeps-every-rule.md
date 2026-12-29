# A build of the Web App no longer loses a style now and then

- **Date:** 2026-12-29
- **Type:** fix
- **Scope:** `kit`, `web`

[中文版](2026-12-29-stylesheet-keeps-every-rule.zh.md)

In about 7 of 1,000 builds the tool that shrinks the stylesheet dropped one rule of the component kit without saying so, and a part of the page was drawn without it. A build now shrinks the stylesheet in separate processes until two results are the same.
