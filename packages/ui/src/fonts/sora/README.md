# Sora brand face

`sora-600-brand.woff2` is **not** covered by this repository's Apache-2.0 licence. It is cut from
Sora, a typeface by the Sora Project Authors, and is governed by the SIL Open Font License 1.1,
reproduced beside it in [`OFL.txt`](OFL.txt) (byte for byte the source's own) and, whitespace-
normalized, in [`../LICENSES/sora.txt`](../LICENSES/sora.txt), the copy the Credits page shows and
the `penguinUi()` Vite plugin emits. The licence names no Reserved Font Name. The file keeps every
name record of the font, its copyright notice and licence fields included.

The public sites' header (the landing page, the docs and the gallery) sets the product name in it,
as the logo kit (`assets/logo/`) does; `sora.css` declares it as "Sora Brand", and `../../site.css`
imports that sheet.

| | |
| --- | --- |
| Source | `ofl/sora/Sora[wght].ttf` in https://github.com/google/fonts at commit `a926665019d3f7f25c8b1212cecbfa871e70de82` |
| Source sha256 | `84ff7096ae3ec6c8be47d906d1a0ba4de7f2ce78c615275c77301964a316e16c` |
| Instance | `SOURCE_DATE_EPOCH=1777024232 fonttools varLib.instancer 'Sora[wght].ttf' wght=600 --update-name-table -o Sora-SemiBold.ttf` (fontTools 4.69.1); "Sora SemiBold", version 2.000, sha256 `6db0c33e51bf3d1e8281fcf44bdff3d449aa36e1047cdf8fdc1e66d07ac04462`, the same file the logo kit uses |
| Subset | the characters of `PenguinHarness`, default layout features, every name record, hinting kept; WOFF2 (brotli 1.2.0) |
| `sora-600-brand.woff2` | 1,720 bytes, sha256 `f65945211e3077d2ab34e6f06552775027151fcde1fc1f99c6c89821b813d2ca` |
| `OFL.txt` sha256 | `ba0b9729c9428ba79a0459ab8ec575791b51509dbec213e383d0316d37fec299` |

`packages/ui/scripts/build-sora-brand.py` writes the WOFF2 from the source file and checks both
checksums on the way; do not edit it by hand. From the repository root:

```sh
uv run packages/ui/scripts/build-sora-brand.py '<path>/Sora[wght].ttf'           # rebuild
uv run packages/ui/scripts/build-sora-brand.py '<path>/Sora[wght].ttf' --check   # compare only
```

The script's docstring shows how to fetch the source at the pinned commit.
