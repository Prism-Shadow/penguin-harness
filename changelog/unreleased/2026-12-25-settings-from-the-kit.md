# Settings, Storage and Backup are drawn with the component library

- **Date:** 2026-12-25
- **Type:** refactor
- **Scope:** `web`, `kit`

[中文版](2026-12-25-settings-from-the-kit.zh.md)

The pictures of themes, fonts and backgrounds, the background's position, the error lines and the rows of options in Settings are now parts of the component library, so other pages and plugins can use them too. Settings looks as before, apart from the small changes below.

## Details

- An error under a setting now opens and closes gently instead of appearing at once.
- On a phone, a choice of Agent access stands in the same box as other choices.
- The line under a dragged row in the plugin options no longer moves the rows.
- The section list of the Project settings looks like the sidebar: its names are in full ink and stand closer together.
- The head of a plugin's options table and the start page of Settings on a phone have no grey ground any more, as elsewhere.
- New in the library: `KeepRoom`, `PictureChoice`, `AlignmentPicker`, and options for selects, sliders, tables, toggles and row actions.
