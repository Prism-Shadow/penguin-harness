# The Web App sets its logo's name in the brand face

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `web`, `ui`, `session`
- **PR:** [#2614](https://github.com/Prism-Shadow/penguin-harness/pull/2614)

[中文版](2026-12-30-app-brand-name.zh.md)

Where the penguin and the name "PenguinHarness" stand together as the logo, the Web App now sets the name as the logo does: in the brand face (Aleo), navy on light and off-white on dark. It looks the same in every theme; before, it took the theme's own title face, size and colour.

## Details

- **Places**: the page of a new chat, the sign-in page and the About dialog. The name in running text, window titles and the phone's top bar kept the theme's face.
- **Penguin in light mode**: in the same three places the penguin lost its white tile, which stood out on the themes' tinted pages. Dark mode kept it. The Doodle theme still draws its own penguin on the page of a new chat.
- **Narrow pages**: where penguin and name do not fit on one line, the name moves below the penguin whole. It breaks between "Penguin" and "Harness" only in a pane narrower than the name itself.
- **Offline**: the app uses the font file of the public sites (2,132 bytes, only the letters of the name) and serves it with its own build. The shared rules moved from `site.css` to `packages/ui/src/brand.css`, which the sites and the app both import.
