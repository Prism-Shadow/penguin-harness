# Status text can be read in every theme

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `kit`, `ui`

[中文版](2026-12-22-readable-status-badges.zh.md)

Three texts were too faint in some themes and now reach a contrast of 4.5:1 everywhere: the label of a warning badge (2.8:1 in Frost light, 3.3 to 3.5 in Doodle and GitHub light), the red text of an error on a grey card in Frost dark (4.2), and secondary text on a row under the pointer in GitHub light (4.1 to 4.4).

## Details

- The kit's warning badge and the context gauge read a new token, `--warning-ink`, which a theme pack builds from its text tone for warnings instead of its bright fill. The red badge's label is a step lighter in dark.
- Frost's red text is a step lighter in dark, GitHub's secondary text a step darker in light.
- The contrast tests of the themes and of the badges cover these pairs.
