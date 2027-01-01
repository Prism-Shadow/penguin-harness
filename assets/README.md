# PenguinHarness Brand Assets

[中文版](README.zh.md)

Official PenguinHarness logo files. The logo comes in two forms: the icon with the name beside it, as in the header of [penguin.ooo](https://penguin.ooo/), and the full logo, a larger icon beside the name, a thin rule and the line "Open RSI Harness for Everyone".

(`readme/` beside these holds the generated images of the repository README; see [CONTRIBUTING](../.github/CONTRIBUTING.md).)

## Logos

### On light backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/light/penguinharness-logo-full-on-light.png" alt="PenguinHarness full logo on a light background" height="72" /> | Full logo, with the line | [SVG](logo/penguinharness-logo-full-on-light.svg) · PNG [600](logo/penguinharness-logo-full-on-light-600w.png) / [1200](logo/penguinharness-logo-full-on-light-1200w.png) / [2400](logo/penguinharness-logo-full-on-light-2400w.png) px wide |
| <img src="previews/light/penguinharness-logo-on-light.png" alt="PenguinHarness logo on a light background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-light.svg) · PNG [600](logo/penguinharness-logo-on-light-600w.png) / [1200](logo/penguinharness-logo-on-light-1200w.png) / [2400](logo/penguinharness-logo-on-light-2400w.png) px wide |
| <img src="previews/light/penguinharness-icon-on-light.png" alt="PenguinHarness icon on a light background" height="56" /> | Icon, transparent | [SVG](logo/penguinharness-icon-on-light.svg) · PNG [256](logo/penguinharness-icon-on-light-256.png) / [512](logo/penguinharness-icon-on-light-512.png) / [1024](logo/penguinharness-icon-on-light-1024.png) px |

### On dark backgrounds

| Preview | Use | Files |
| --- | --- | --- |
| <img src="previews/dark/penguinharness-logo-full-on-dark.png" alt="PenguinHarness full logo on a dark background" height="72" /> | Full logo, with the line | [SVG](logo/penguinharness-logo-full-on-dark.svg) · PNG [600](logo/penguinharness-logo-full-on-dark-600w.png) / [1200](logo/penguinharness-logo-full-on-dark-1200w.png) / [2400](logo/penguinharness-logo-full-on-dark-2400w.png) px wide |
| <img src="previews/dark/penguinharness-logo-on-dark.png" alt="PenguinHarness logo on a dark background" height="48" /> | Logo (default) | [SVG](logo/penguinharness-logo-on-dark.svg) · PNG [600](logo/penguinharness-logo-on-dark-600w.png) / [1200](logo/penguinharness-logo-on-dark-1200w.png) / [2400](logo/penguinharness-logo-on-dark-2400w.png) px wide |
| <img src="previews/dark/penguinharness-icon.png" alt="PenguinHarness icon on a dark background" height="56" /> | Icon, on its white tile (also the app icon) | [SVG](logo/penguinharness-icon.svg) · PNG [256](logo/penguinharness-icon-256.png) / [512](logo/penguinharness-icon-512.png) / [1024](logo/penguinharness-icon-1024.png) px |

On light backgrounds the icon has no tile, so the background shows through. On dark backgrounds it keeps its white rounded tile, which the penguin's dark body needs; this tiled file is also the app icon. Every PNG has a transparent background, with the edge colour stored under its transparent pixels so tools that resize or export without premultiplied alpha show no dark fringe.

## Usage

- **Full logo** where PenguinHarness is introduced and there is room for it: a README, a title slide, a poster. **Logo** in headers and at small sizes; **icon** for avatars, app tiles, favicons and other square or small spaces.
- **The icon's colours never change.** Every file draws the penguin and swooshes in their shipped colours; the only differences are the white tile (left out on light backgrounds) and the colour of the text (navy on light, off-white on dark) and of the full logo's rule.
- **SVG** wherever the medium accepts it; PNG otherwise. The SVGs have no text and no font dependency: all text is drawn as outlines.
- **Clear space:** keep at least a quarter of the icon's height free on every side of a logo or the icon.
- **Minimum size:** the full logo at 64 px tall on screen or 16 mm in print, below which its line is hard to read; the logo at 20 px (about 113 px wide) or 5 mm; the icon at 16 px.

## Colours

| Colour | Hex | Where |
| --- | --- | --- |
| Penguin Navy | `#0b2963` | the text on light backgrounds; the deep stop of the swoosh gradient |
| Penguin Blue | `#015dfc` | the swooshes, and the end of their gradient; the full logo's rule on light backgrounds |
| Penguin Ink | `#111b2a` → `#091423` | the penguin's body (gradient) |
| Tile | `#fefefe` | the icon's rounded tile, in the dark-background files and the app icon |
| Text on dark backgrounds | `#f0f0f0` | the text on dark backgrounds |
| Rule on dark backgrounds | `#5b94fd` | the full logo's rule on dark backgrounds: Penguin Blue, lighter |

## Do and don't

- Do use the files as they are and scale them proportionally.
- Don't recolour the icon or tint, invert or flatten it to one colour; don't set the name in black or grey (on light backgrounds it is Penguin Navy). Don't stretch or squash, rearrange or resize the parts against each other, retype the text in another font, change or translate the line, or add shadows, outlines, glows or other effects.
- Don't put the logo on a busy photo or a background that hides the text; place it on a plain area or use the icon alone.

## Fonts

Both fonts are licensed under the SIL Open Font License 1.1 ([Aleo](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/OFL.txt), [Roboto](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/OFL.txt)), which permits converting the glyphs into outlines in artwork such as a logo.

**The name** is set in **Aleo Regular** by the Aleo Project Authors, with a round-joined stroke of 0.0128 em on each side merged into its outlines. The stroke gives the letters their weight and rounds the corners of their serifs. The site header sets the name in the same outlines, as a small web font.

- In the logo the name's size is 16/28 of the icon's height, the gap between them 8/28 and the letter spacing +0.02 em: the proportions of the site header (28 px icon, 8 px gap, 16 px name).
- In the full logo the icon stands 2.7 times as tall as the name's capitals (on dark backgrounds the tile does), and the letter spacing is +0.025 em. The rule is exactly as wide as the name; the line below it starts with the name, set at a font size of half the height of the name's capitals, with +0.04 em of spacing. The repository's README shows copies on a board in GitHub's page colour (`readme/logo-light.svg`, `readme/logo-dark.svg`), which stay readable when the reader's system and the page differ in theme.

**The line** in the full logo is set in **Roboto Medium** (weight 500) by the Roboto Project Authors.

Both ship as variable fonts; the kit uses static instances made from google/fonts at commit `a926665019d3f7f25c8b1212cecbfa871e70de82`:

| | Source | sha256 of the source | sha256 of the font the kit uses |
| --- | --- | --- | --- |
| Name | [`ofl/aleo/Aleo[wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/Aleo%5Bwght%5D.ttf) | `62b6cb49b7b087b341f0307ea3bc871a9690d8947691206ab025d149b8f6ed6f` | `AleoBrand.ttf`: `5aec55891f238f20c0545bf44574726a0cf6e24950cd776c0485a320ac8aa673` |
| Line | [`ofl/roboto/Roboto[wdth,wght].ttf`](https://github.com/google/fonts/blob/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf) | `d7598e12c5dbef095ff8272cfc55da0250bd07fbdecbac8a530b9b277872a134` | `Roboto-Medium.ttf`: `814369083a2efe235c31c172692ce9605d3679501c9b0f9e4d07426dbc23290d` |

[`packages/ui/scripts/build-aleo-brand.py`](../packages/ui/scripts/build-aleo-brand.py) makes the name's font; fontTools 4.69.1 makes the line's. Timestamps are set to that commit's date, so every byte is reproducible.

## Regenerating

[`scripts/build.mjs`](scripts/build.mjs) rebuilds every file in `logo/` and `previews/` from the product icon (`packages/landing/public/penguin-logo.svg`) and the two fonts above, using the Playwright Chromium already in the repo's dev dependencies. From the repository root, with [uv](https://docs.astral.sh/uv/) installed:

```sh
mkdir -p /tmp/logo && cd /tmp/logo
curl -fL -o "Aleo[wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/aleo/Aleo%5Bwght%5D.ttf"
curl -fL -o "Roboto[wdth,wght].ttf" "https://raw.githubusercontent.com/google/fonts/a926665019d3f7f25c8b1212cecbfa871e70de82/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf"
SOURCE_DATE_EPOCH=1777024232 uvx --from fonttools==4.69.1 fonttools varLib.instancer "Roboto[wdth,wght].ttf" wght=500 wdth=100 --update-name-table -o Roboto-Medium.ttf
cd -
uv run packages/ui/scripts/build-aleo-brand.py "/tmp/logo/Aleo[wght].ttf" --check --ttf /tmp/logo/AleoBrand.ttf
pnpm install
pnpm --filter @prismshadow/penguin-web exec playwright install chromium
node assets/scripts/build.mjs --name-font /tmp/logo/AleoBrand.ttf --line-font /tmp/logo/Roboto-Medium.ttf
```
