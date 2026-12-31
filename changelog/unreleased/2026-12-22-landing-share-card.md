# The browser tab and the share card carry the new headline

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `landing`
- **PR:** [#2407](https://github.com/Prism-Shadow/penguin-harness/pull/2407)

[中文版](2026-12-22-landing-share-card.zh.md)

The browser tab and the share title of the home page now read “PenguinHarness - A more efficient, safer self-hosted platform for AI agents”, in both languages. The share image shows the same line in place of “From Vibe-Coding to Vibe-Finetuning”.

## Details

- The image keeps its file name, `og-cover.png`, and its size. Pages now link to it as `og-cover.png?v=2`: Facebook caches a share image by its address, so under the old address it would keep showing the old picture.
- Blog, plugin and benchmark pages share the same image and link to the new address too.
