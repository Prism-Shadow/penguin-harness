# The frontend skill requires a real-browser review of every UI change

- **Date:** 2026-12-08
- **Type:** process
- **Scope:** `skills`
- **PR:** [#2083](https://github.com/Prism-Shadow/penguin-harness/pull/2083)

[中文版](2026-12-08-ui-review-skill.zh.md)

Added `.agents/skills/penguin-harness-frontend/reference/ui-review.md`, a mandatory review step for every UI change. After the PR is pushed, the agent shoots the changed pages on the test box in a real browser, looks at every screenshot itself, measures each changed control against its nearest sibling page, and fixes and re-shoots before it reports. The PR lists the before and after screenshot paths.

## Details

- The capture matrix: widths 1440 and 1024 (plus a narrow width when the page is responsive), device pixel ratios 1 and 2, light and dark, at least two theme packs, zh and en, plus hover, focus, open menus, and the empty, loading and error states.
- A checklist with a one-line check per item: consistency with sibling pages, hierarchy and grouping, spacing rhythm, grid alignment, control sizing, density, empty, loading and error states, text that does not jump, hover, focus and keyboard behaviour, truncation in zh and en, dark-mode contrast, themes, icons, gradients, motion and console errors.
- A list of the UI failures that were shipped and corrected, and a sources list crediting the public review skills and guidelines the checklist draws on, with their licences.
- The frontend skill's introduction and Verify section, and the dev skill's reading table and verification section, point to the new reference.
