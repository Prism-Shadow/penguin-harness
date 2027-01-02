# Fonts

The faces `@prismshadow/penguin-ui` bundles, which theme names each one, what they cost, the licence
each one carries and what that licence asks of the app, and how to update them. Bundled rather than
fetched from a CDN, so the desktop build renders offline.

## Families

| theme | sans (reading) | ui (chrome) | mono | CJK |
| --- | --- | --- | --- | --- |
| Primer `github` | system sans | = sans | JetBrains Mono Variable | system CJK |
| Frost `modern` | **MiSans** 400 / 500 | = sans | JetBrains Mono Variable | MiSans (the same family) |
| Console `geek` | IBM Plex Sans Variable | = sans | JetBrains Mono Variable | Noto Sans SC Variable |
| Doodle `doodle` | Shantell Sans Variable | = sans | JetBrains Mono Variable | LXGW WenKai GB Screen |

Two faces per theme since the theme identities (2026-09-19): `--ui-font-ui` is the chrome's face
(`body` sets it; navigation, controls, labels, headings, badges, tables) and `--ui-font-sans` the
reading face (message text, prose, the composer's input opt in with `font-sans`). Every theme points
both at one family; Console set its chrome in a mono face until 2026-09-30, and now keeps mono for
code and a few technical marks (the status-line tags, a step's label and block bar, chart axis
labels). The display face is the chrome face everywhere: Console's h1 is the Plex Sans bold, and IBM
Plex Sans Condensed 600 (the old uppercase h1) stays declared in `themes/geek/fonts.css` but unnamed until its
dependency is dropped.

| family | files | source | licence |
| --- | --- | --- | --- |
| Mona Sans Variable | `themes/github/fonts.css`: latin + latin-ext — a pairing option; no theme names it since 2026-10-02 | `@fontsource-variable/mona-sans` | OFL-1.1 |
| JetBrains Mono Variable | `themes/github/fonts.css`: latin + latin-ext (Frost and Console name the same faces) | `@fontsource-variable/jetbrains-mono` | OFL-1.1 |
| MiSans | `themes/modern/fonts.css` → `misans/misans.css`: Regular as 400 and Medium as 500, 99 `unicode-range` slices each | vendored: `scripts/build-misans.py` cuts them from Xiaomi's official package | MiSans Font Intellectual Property License Agreement |
| IBM Plex Sans Variable | `themes/geek/fonts.css`: latin + latin-ext | `@fontsource-variable/ibm-plex-sans` | OFL-1.1 |
| IBM Plex Sans Condensed | `themes/geek/fonts.css`: 600, latin + latin-ext | `@fontsource/ibm-plex-sans-condensed` | OFL-1.1 |
| Noto Sans SC Variable | `cjk.css`: fontsource's own sheet, 101 `unicode-range` slices | `@fontsource-variable/noto-sans-sc` | OFL-1.1 |
| Shantell Sans Variable | `shantell-sans.css`: latin + latin-ext | `@fontsource-variable/shantell-sans` | OFL-1.1 |
| LXGW WenKai GB Screen | `themes/doodle/fonts.css`: 400, the 48 `unicode-range` slices in `themes/doodle/fonts/` that hold any character of the GB2312 grid | vendored: `scripts/vendor-wenkai.mjs` copies them from the pinned `lxgw-wenkai-screen-web` 1.530.0 tarball | OFL-1.1, with the author's permission for web-delivery subsets to keep the font's name |
| Aleo | `aleo/aleo.css` (imported by `brand.css`, not by `index.css`): the letters of "PenguinHarness", Aleo Regular with a thin round-joined stroke merged in — the logo's name on the public sites and in the app, no theme | vendored: `scripts/build-aleo-brand.py` cuts it from the pinned google/fonts `Aleo[wght].ttf` | OFL-1.1 |

Why these faces: Mona Sans was Primer's face from W1a (2026-09-30) until 2026-10-02 and stays as a
pairing option; Primer reads in the platform's own faces. MiSans gives Frost one family for Latin and
Chinese, so a zh line sits in the same face as the English around it; no other face on the shortlist
has Chinese. IBM Plex Sans is Console's main face, chrome and reading text alike, and JetBrains
Mono, the code face every theme shares, sets its code and its technical marks.

Doodle (2026-11-04) reads in two hand-drawn faces chosen by specimen at the 13–16px rungs, light
and dark, DPR 1 and 2: Shantell Sans held its letters apart where Patrick Hand and Kalam crowded
and Kevin Sans and Short Stack ran wide; LXGW WenKai GB Screen read a touch crisper at 13px than
Xiaolai, and its licence lets web-delivery subsets keep the font's name, which Xiaolai's reserved
names do not. WenKai's web release is sliced by character frequency, so the 48 slices that hold
the GB2312 grid are 2.8 MB of its 13.7 MB; the rare ideographs, Hangul and symbols in the other
211 fall back to Noto Sans SC and then the platform. WenKai ships one weight, and Frost's recipes
turn weight synthesis off, so Han in a bold title stays in it.

Frost ships two MiSans weights and no more, so `themes/modern/recipes.css` turns off weight synthesis: a 600
or 700 request renders in Medium instead of a synthesized bold, which smears Han strokes. Frost's
own tokens stop at 500.

## The brand face

Where the penguin and the product name stand together as the logo, on the public sites and in the
Web App (the start page, the sign-in page and About, the same in every theme), the name is set in
**Aleo Regular with a thin round-joined stroke**, as the logo kit does; all other text keeps the
sites' system font stack or the theme's faces. `aleo/aleo-brand.woff2` holds only the glyphs of
"PenguinHarness" (2,132 bytes), cut by `scripts/build-aleo-brand.py` from Aleo's variable font at a
pinned google/fonts commit, with the stroke merged into the outlines (SIL OFL 1.1; `aleo/README.md`
has the source, the steps and the checksums). `brand.css` imports `aleo/aleo.css` and holds the
name's class; `site.css` and the app's `styles.css` import `brand.css`. The landing page and the
docs keep Vite's default `assetsInlineLimit`, so the face rides inside their stylesheet as a data
URI; the app and the gallery, which never inline a font, emit it as a file of their build.

## Loading

Font files and font declarations cost differently:

- **Files.** A browser fetches a font file only when an element's `font-family` names its family
  and its text falls inside the face's `unicode-range`. Each theme pack names only its own
  families, so a session downloads its theme's faces and nothing else, and only the slices its text
  touches. The consumers' Vite configs never inline a font (`build.assetsInlineLimit`), so every
  slice stays a file of its own.
- **Declarations.** `index.css` declares every theme's faces unconditionally, so all of them are
  rules in the app's main stylesheet and every session downloads them, Primer's included: about
  94 KB of the stylesheet's 122 KB gzipped, most of it the `unicode-range` lists of MiSans's 198
  faces and Noto's 101. That cost was accepted on 2026-09-18 over loading each theme's font sheet
  on demand.

Font files fetched on a specimen page (the same paragraphs, headings, controls and a code frame in
each language; Playwright network log, identical in light and dark):

| theme | English page | Chinese page |
| --- | --- | --- |
| Primer | JetBrains Mono only (system faces otherwise) | the same |
| Frost | 5 files, 92.6 KB (MiSans 3 + 1 slices, JetBrains Mono) | 27 files, 627 KB (MiSans 16 + 10 slices, JetBrains Mono) |
| Console | not measured since it took JetBrains Mono (2026-09-30) | not measured |

## Bytes in `dist/`

Every declared face is emitted into a consumer's build (the served app, the desktop bundle, the
gallery), because the offline desktop app needs them all:

| family | files | bytes |
| --- | ---: | ---: |
| MiSans 400 | 99 | 2,121,092 |
| MiSans 500 | 99 | 2,135,204 |
| Noto Sans SC Variable | 101 | 4,516,508 |
| Mona Sans Variable | 2 | 55,312 |
| JetBrains Mono Variable | 2 | 55,600 |
| IBM Plex Sans Variable | 2 | 76,676 |
| IBM Plex Sans Condensed 600 | 2 | 35,860 |
| Shantell Sans Variable | 2 | 116,484 |
| LXGW WenKai GB Screen (GB2312 slices) | 48 | 2,755,632 |
| Aleo (the letters of the product name) | 1 | 2,132 |
| **total** | **358** | **11,870,500** |

MiSans covers the characters of Noto's slice partition plus its own other non-ideograph characters.
The roughly 15,500 rare ideographs outside that partition are not shipped (they would add 2.46 MB per
weight) and fall back to the system CJK face, as they do under the other themes.

## Licences

The `penguinUi()` Vite plugin emits every text in `LICENSES/` beside the build as
`fonts-licenses/<name>.txt`.

**OFL-1.1 faces.** `scripts/sync-font-licenses.mjs` mirrors each fontsource package's `LICENSE` into
`LICENSES/<package>.txt` (`pnpm --filter @prismshadow/penguin-ui sync:font-licenses`, `--check` to
verify without writing).

**LXGW WenKai GB Screen.** SIL OFL 1.1 with the author's additional permission: the reserved
names may stay on versions subsetted or converted solely for web font delivery that are not made
available as installable desktop fonts — which the slices are, and nothing offers them for
download on their own. `LICENSES/lxgw-wenkai-gb-screen.txt` is the release repository's `OFL.txt`
(https://github.com/lxgw/LxgwWenKai-Screen, sha256 `ba38832f…62fd8b6` as `vendored-fonts.json`
pins it in full), whitespace-normalized; its copyright lines are the ones the font's name table
carries.

**MiSans.** Xiaomi Inc. publishes MiSans under the MiSans Font Intellectual Property License
Agreement: https://hyperos.mi.com/font-download/MiSans%E5%AD%97%E4%BD%93%E7%9F%A5%E8%AF%86%E4%BA%A7%E6%9D%83%E8%AE%B8%E5%8F%AF%E5%8D%8F%E8%AE%AE.pdf
(sha256 `4a93a27cd2bd81b3b5ecfd0a853144a876fa26938a93a68443c67d74172fcb86`, retrieved 2026-09-17).
`LICENSES/misans.txt` is that PDF's bilingual text, transcribed: paragraphs rejoined across the PDF's
line breaks, and the Kangxi-radical code points the PDF's text layer uses (`⽤` for `用`) written as
the ideographs they stand for. The sync script never rewrites it; its `--check` confirms that it is
present and names its licence (`vendored-fonts.json` lists it).

What the licence asks, and where the app does it:

| condition | how it is met |
| --- | --- |
| 1. The software states that it uses MiSans. | The Web App's account menu ends with a credit line in both dictionaries (`S.settings.fontCredit`). |
| 2. No adaptation or redevelopment of the font or its components. | The slices are subsets delivered as WOFF2: every glyph they carry keeps its outline, hinting, metrics and name, every feature and every name record is kept, and `build-misans.py` reads each finished file back and fails unless it matches the official TTF. The maintainer decided on 2026-09-17 that cutting the official TTFs into these slices is delivery, not adaptation. |
| 3. No renting, sublicensing or redistributing the font on its own. | The slices are part of the application: committed in its source tree, and shipped inside its builds and its npm package. Nothing links to them or offers them for download on their own, and the full TTF is never committed. |
| 4. Copies keep the copyright notice and the agreement. | Every slice keeps the font's name table (its copyright record included), and `fonts-licenses/misans.txt` ships beside the files in every build. |
| 5. No illegal use. | — |

## Updating

- **A fontsource face:** change the dependency, run `pnpm install`, then `sync:font-licenses`, and
  check the paths in the theme's font sheet against the package's `files/`.
- **LXGW WenKai GB Screen:** point `vendored-fonts.json`'s `wenkai` entry at the new
  `lxgw-wenkai-screen-web` tarball (its URL, `packageIntegrity` and `version`), then run
  `node packages/ui/scripts/vendor-wenkai.mjs` (`--check` compares without writing); re-read the
  release's `OFL.txt` against `LICENSES/lxgw-wenkai-gb-screen.txt`.
- **MiSans:** download the official package from https://hyperos.mi.com/font/ (the site asks you to
  accept the licence first), then from the repository root run
  `uv run packages/ui/scripts/build-misans.py <MiSans.zip>` (or `pnpm --filter
  @prismshadow/penguin-ui fonts:misans /absolute/path/to/MiSans.zip`: pnpm runs the script in
  `packages/ui`, so a relative path would not resolve); `--check` rebuilds in a temporary directory
  and compares byte for byte. The script pins the sha256 of the Regular and Medium TTFs it accepts,
  so a new MiSans release is a deliberate change: update the pins, rebuild, review the slices, and
  re-read the licence PDF for changes.
