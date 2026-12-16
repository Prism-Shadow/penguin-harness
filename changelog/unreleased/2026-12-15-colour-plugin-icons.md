# Plugins can ship a full-colour icon, and App Center names in Chinese break only between words

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `core`, `server`, `web`, `ui`, `skills`
- **PR:** [#2254](https://github.com/Prism-Shadow/penguin-harness/pull/2254)

[中文版](2026-12-15-colour-plugin-icons.zh.md)

The market can show the registry’s full-colour icon before installation. Results, covers, details and the install guide share the same icon selection. A placeholder keeps the page usable while the server fetches and verifies the image against its SHA-512 digest. Previewing the icon requires no package download.

A workbench's App Center declaration takes an optional `colorIcon` beside `icon` (`"colorIcon": "ui/icon.svg"`), and a plugin's card takes one beside its own `icon`. It is a file the package ships, held to the same rules as `icon`: an SVG, PNG, JPEG, WebP, GIF or AVIF of at most 256 KB, recognised by its bytes, an SVG passing the same deny-list. A monochrome SVG is refused there, since it is a mark and belongs in `icon`. `icon` keeps its meaning: the monochrome mark.

The App Center tile and the sidebar's round mark draw the colour icon filling the shape edge to edge, rounded by the shape and under the same shadow as every other tile, the top highlight included. The folder previews, the Agent's workbench rows, and the plugin market's tiles, detail and install and uninstall dialogs draw it the same way; a market card's cover draws it on the untinted field. Docks, the floating launcher, the `+` menu and the start page keep drawing the mark as a bare glyph, and the Skills and hook packages a plugin installs keep wearing the mark. Our own artwork still wins over both. When the colour icon fails to load, the mark on its coloured tile takes its place, else the default app icon.

The listings carry it as `colorIcon` (`{ url, tint: false }`), served at `GET /api/projects/:p/agents/:a/workbenches/:id/app-center/color-icon?rev=…` and `GET /api/plugins/:plugin/color-icon?rev=…`, and re-rooted onto a machine's proxy like `icon`. A colour icon that does not hold up costs only itself: the workbench keeps its shortcut, drawn with `icon`, and its load hints name the fix; a card's is dropped with one warning. Servers that predate the key ignore it and draw `icon`.

An App Center tile's name, in a folder and on a dock's start page too, breaks a Chinese name at a space or a punctuation mark, never between two characters of one word. A phrase (the text between two spaces) measured wider than the tile's line breaks between two of its words, found with the platform's word segmenter (`Intl.Segmenter`): characters it splits one by one stay together, and a single character binds to the word before it at the end of the run and to the word after it elsewhere. A phrase that fits takes no such break, so a name of two phrases still breaks at the space between them. Only a single word too long for a line breaks inside it. Latin names wrap as before.

The `penguin-plugin` Skill describes `colorIcon` and the mark's role, and drops the old note that a tile without an icon shows a coloured letter.
