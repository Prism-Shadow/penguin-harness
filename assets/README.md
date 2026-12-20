# PenguinHarness Brand Assets

[中文版](README.zh.md)

Official PenguinHarness logo files. The lockup is the one in the header of [penguin.ooo](https://penguin.ooo/): the icon on the left, the name on the right.

(`readme/` beside these holds the generated images of the repository README; see [CONTRIBUTING](../.github/CONTRIBUTING.md).)

## Logos

### On light backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/light/penguinharness-logo-on-light.png" alt="PenguinHarness logo on a light background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-light.svg) · PNG [600](logo/penguinharness-logo-on-light-600w.png) / [1200](logo/penguinharness-logo-on-light-1200w.png) / [2400](logo/penguinharness-logo-on-light-2400w.png) px wide |
| <img src="previews/light/penguinharness-icon-on-light.png" alt="PenguinHarness icon on a light background" height="56" /> | Icon, transparent | [SVG](logo/penguinharness-icon-on-light.svg) · PNG [256](logo/penguinharness-icon-on-light-256.png) / [512](logo/penguinharness-icon-on-light-512.png) / [1024](logo/penguinharness-icon-on-light-1024.png) px |

### On dark backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/dark/penguinharness-logo-on-dark.png" alt="PenguinHarness logo on a dark background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-dark.svg) · PNG [600](logo/penguinharness-logo-on-dark-600w.png) / [1200](logo/penguinharness-logo-on-dark-1200w.png) / [2400](logo/penguinharness-logo-on-dark-2400w.png) px wide |
| <img src="previews/dark/penguinharness-icon.png" alt="PenguinHarness icon on a dark background" height="56" /> | Icon, on its white tile (also the app icon) | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |

On light backgrounds the icon has no tile, so the background shows through. On dark backgrounds it keeps its white rounded tile, which the penguin's dark body needs; this tiled file is also the app icon. Every PNG has a transparent background, with the edge colour stored under its transparent pixels so tools that resize or export without premultiplied alpha show no dark fringe.

## Usage

- **Logo** when there is room for the name; **icon** for avatars, app tiles, favicons and other square or small spaces.
- **The icon's colours never change.** Every file draws the penguin and swooshes in their shipped colours; the only differences are the white tile (left out on light backgrounds) and the name's colour (navy on light, off-white on dark).
- **SVG** wherever the medium accepts it; PNG otherwise. The SVGs have no text and no font dependency: the name is drawn as outlines.
- **Clear space:** keep at least a quarter of the icon's height free on every side of the logo or the icon.
- **Minimum size:** the logo at 20 px tall on screen (about 112 px wide) or 5 mm in print; the icon at 16 px.

## Colours

| Colour | Hex | Where |
| --- | --- | --- |
| Penguin Navy | `#0b2963` | the name in `logo-on-light`; the deep stop of the swoosh gradient |
| Penguin Blue | `#015dfc` | the swooshes, and the end of their gradient |
| Penguin Ink | `#111b2a` → `#091423` | the penguin's body (gradient) |
| Tile | `#fefefe` | the icon's rounded tile, in the dark-background files and the app icon |
| Wordmark on dark backgrounds | `#f0f0f0` | the name in `logo-on-dark` |

## Do and don't

- Do use the files as they are and scale them proportionally.
- Don't recolour the icon or tint, invert or flatten it to one colour; don't set the name in black or grey (on light backgrounds it is Penguin Navy). Don't stretch or squash, rearrange or resize the icon against the name, retype the name in another font, or add shadows, outlines, glows or other effects.
- Don't put the logo on a busy photo or a background that hides the name; place it on a plain area or use the icon alone.

## Font

The name is set in **Sora SemiBold** (weight 600, version 2.000) by the Sora Project Authors, licensed under the [SIL Open Font License 1.1](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/OFL.txt), which permits converting the glyphs into outlines in artwork such as a logo. Letter spacing is −0.02 em; the name's size is 15/28 of the icon's height and the gap between them 8/28, the proportions of the site header (28 px icon, 8 px gap, 15 px name).

Sora ships as a variable font; the kit uses a static weight-600 instance of it:

- **Source:** [`ofl/sora/Sora[wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/Sora%5Bwght%5D.ttf) in google/fonts at commit `a926665019d3f7f25c8b1212cecbfa871e70de82`, sha256 `84ff7096ae3ec6c8be47d906d1a0ba4de7f2ce78c615275c77301964a316e16c`.
- **Instance:** `SOURCE_DATE_EPOCH=1777024232 fonttools varLib.instancer "Sora[wght].ttf" wght=600 --update-name-table -o Sora-SemiBold.ttf` with fontTools 4.69.1. The epoch is that commit's date, so the file's timestamp, and with it every byte, is reproducible.
- **Result:** `Sora-SemiBold.ttf`, sha256 `6db0c33e51bf3d1e8281fcf44bdff3d449aa36e1047cdf8fdc1e66d07ac04462`.

## Regenerating

[`scripts/build.mjs`](scripts/build.mjs) rebuilds every file in `logo/` and `previews/` from the product icon (`packages/landing/public/penguin-logo.svg`) and the Sora SemiBold instance above, using the Playwright Chromium already in the repo's dev dependencies:

```sh
python3 -m venv /tmp/sora && /tmp/sora/bin/pip install fonttools==4.69.1
curl -fL -o "/tmp/sora/Sora[wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/sora/Sora%5Bwght%5D.ttf"
SOURCE_DATE_EPOCH=1777024232 /tmp/sora/bin/fonttools varLib.instancer "/tmp/sora/Sora[wght].ttf" wght=600 --update-name-table -o /tmp/sora/Sora-SemiBold.ttf
pnpm install
pnpm --filter @prismshadow/penguin-web exec playwright install chromium
node assets/scripts/build.mjs --font /tmp/sora/Sora-SemiBold.ttf
```
