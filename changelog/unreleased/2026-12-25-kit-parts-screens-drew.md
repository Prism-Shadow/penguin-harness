# The component kit has the parts that screens drew by hand

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `kit`, `kit-site`

[中文版](2026-12-25-kit-parts-screens-drew.zh.md)

The Web App's screens drew some things by hand because the component kit had no part for them. The kit now has these parts, each with a page and an example.

## Details

- New components: `MatchText`, `CornerCount`, `CornerDot`, `CornerMark`, `Listbox` with `listboxField`, `DocumentFrame`, `IconText`, `CoveredPane`, `KeepRoom`, `CreateMenu`, `ConfirmDialog`, `SortableDropLine`, `CodeBlockMark`, `ChatHeaderStats` and `ChatHeaderFind`.
- `FindBarRow`, `FindBarAction` and `FindBarExtra` fold a find bar's extra controls into a menu when its line is short.
- New looks: `variant="outline"` on `ItemGroup` and `Empty`, `variant="floating"` on `Card`, `variant="plain"` on `Command`.
- New props: `sizing` on `ResizablePanel`, `fit` on `Image`, `wrap` on the select trigger, `beside` on `ItemActions`, `filled` on `Toggle`, `drop` on `TableRow`, `marked` on `TreeItemLabel`.
- New text colors: `text-success-ink`, `text-warning-ink`, `text-info-ink` and `text-destructive-ink`, readable on a pale ground of the same hue.
- `FileUploadOverlay` with `open` needs no `FileUpload` around it. Its `frame` stands a little inside the region, in the focus color, and pales what is under it; the label is one line.
- A context menu no longer grows wider than the window.
