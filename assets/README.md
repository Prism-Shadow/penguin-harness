# PenguinHarness Brand Assets

[中文版](README.zh.md)

Official PenguinHarness logo files. The lockup is the one in the header of [penguin.ooo](https://penguin.ooo/): the icon on the left, the name on the right.

(`readme/` beside these holds the generated images of the repository README; see [CONTRIBUTING](../.github/CONTRIBUTING.md).)

## Logos

### On light backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/light/penguinharness-logo-on-light.png" alt="PenguinHarness logo on a light background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-light.svg) · PNG [600](logo/penguinharness-logo-on-light-600w.png) / [1200](logo/penguinharness-logo-on-light-1200w.png) / [2400](logo/penguinharness-logo-on-light-2400w.png) px wide |
| <img src="previews/light/penguinharness-logo-mono-dark.png" alt="PenguinHarness logo, navy" height="48" /> | Logo, one colour | [SVG](logo/penguinharness-logo-mono-dark.svg) · PNG [600](logo/penguinharness-logo-mono-dark-600w.png) / [1200](logo/penguinharness-logo-mono-dark-1200w.png) / [2400](logo/penguinharness-logo-mono-dark-2400w.png) px wide |
| <img src="previews/light/penguinharness-icon.png" alt="PenguinHarness icon on a light background" height="56" /> | Icon | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |
| <img src="previews/light/penguinharness-icon-mono-dark.png" alt="PenguinHarness icon, navy" height="56" /> | Icon, one colour | [SVG](logo/penguinharness-icon-mono-dark.svg) · PNG [256](logo/penguinharness-icon-mono-dark-256.png) / [512](logo/penguinharness-icon-mono-dark-512.png) / [1024](logo/penguinharness-icon-mono-dark-1024.png) px |

### On dark backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/dark/penguinharness-logo-on-dark.png" alt="PenguinHarness logo on a dark background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-dark.svg) · PNG [600](logo/penguinharness-logo-on-dark-600w.png) / [1200](logo/penguinharness-logo-on-dark-1200w.png) / [2400](logo/penguinharness-logo-on-dark-2400w.png) px wide |
| <img src="previews/dark/penguinharness-logo-mono-white.png" alt="PenguinHarness logo, white" height="48" /> | Logo, one colour | [SVG](logo/penguinharness-logo-mono-white.svg) · PNG [600](logo/penguinharness-logo-mono-white-600w.png) / [1200](logo/penguinharness-logo-mono-white-1200w.png) / [2400](logo/penguinharness-logo-mono-white-2400w.png) px wide |
| <img src="previews/dark/penguinharness-icon.png" alt="PenguinHarness icon on a dark background" height="56" /> | Icon (the same file as on light backgrounds) | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |
| <img src="previews/dark/penguinharness-icon-mono-white.png" alt="PenguinHarness icon, white" height="56" /> | Icon, one colour | [SVG](logo/penguinharness-icon-mono-white.svg) · PNG [256](logo/penguinharness-icon-mono-white-256.png) / [512](logo/penguinharness-icon-mono-white-512.png) / [1024](logo/penguinharness-icon-mono-white-1024.png) px |

The colour icon carries its own white tile, so one file serves both backgrounds, as it does in the site header's light and dark themes. Every PNG has a transparent background, with the edge colour stored under its transparent pixels so tools that resize or export without premultiplied alpha show no dark fringe.

## Usage

- **Logo** when there is room for the name; **icon** for avatars, app tiles, favicons and other square or small spaces.
- **Colour** versions by default; **one-colour** versions only where colour is unavailable (single-ink print, embossing, monochrome screens).
- **SVG** wherever the medium accepts it; PNG otherwise. The SVGs have no text and no font dependency: the name is drawn as outlines.
- **Clear space:** keep at least a quarter of the icon's height free on every side of the logo or the icon.
- **Minimum size:** the logo at 20 px tall on screen (about 107 px wide) or 5 mm in print; the icon at 16 px.

## Colours

| Colour | Hex | Where |
| --- | --- | --- |
| Penguin Navy | `#0b2963` | the name in `logo-on-light`, every shape in the `mono-dark` files; the deep stop of the swoosh gradient |
| Penguin Blue | `#015dfc` | the swooshes, and the end of their gradient |
| Penguin Ink | `#111b2a` → `#091423` | the penguin's body (gradient) |
| Tile | `#fefefe` | the icon's rounded tile |
| Wordmark on dark backgrounds | `#f0f0f0` | the name in `logo-on-dark` |
| One colour, light | `#ffffff` | the `mono-white` files |

## Do and don't

- Do use the files as they are and scale them proportionally.
- Don't recolour any part (in particular, don't set the name in black or grey: on light backgrounds it is Penguin Navy), stretch or squash, rearrange or resize the icon against the name, retype the name in another font, or add shadows, outlines, glows or other effects.
- Don't put the colour logo on a busy photo or a background that hides the name; use a one-colour version instead.

## Font

The name is set in **Inter SemiBold** (weight 600, version 4.001) by Rasmus Andersson, licensed under the [SIL Open Font License 1.1](https://github.com/rsms/inter/blob/master/LICENSE.txt), which permits converting the glyphs into outlines in artwork such as a logo. Letter spacing is −0.025 em; the name's size is 15/28 of the icon's height and the gap between them 8/28, the proportions of the site header (28 px icon, 8 px gap, 15 px name). The site itself sets the name in the reader's system UI font; Inter is the open font the kit fixes it in.

## Regenerating

[`scripts/build.mjs`](scripts/build.mjs) rebuilds every file in `logo/` and `previews/` from the product icon (`packages/landing/public/penguin-logo.svg`) and an Inter SemiBold TrueType file, using the Playwright Chromium already in the repo's dev dependencies:

```sh
pnpm install
pnpm --filter @prismshadow/penguin-web exec playwright install chromium
node assets/scripts/build.mjs --font path/to/Inter-SemiBold.ttf
```
