# Aleo brand face

`aleo-brand.woff2` is **not** covered by this repository's Apache-2.0 licence. It is made from Aleo,
a typeface by the Aleo Project Authors, and is governed by the SIL Open Font License 1.1, reproduced
beside it in [`OFL.txt`](OFL.txt) (byte for byte the source's own) and, whitespace-normalized, in
[`../LICENSES/aleo.txt`](../LICENSES/aleo.txt), the copy the Credits page shows and the `penguinUi()`
Vite plugin emits. The licence names no Reserved Font Name. The file is a modified version: its
outlines are heavier than Aleo's and its family name is "Aleo Brand". It keeps the font's copyright
notice and licence fields.

The public sites and the Web App set the product name in it where it stands beside the penguin as the
logo, as the logo kit (`assets/logo/`) does; `aleo.css` declares it, and `../../brand.css` imports
that sheet.

| | |
| --- | --- |
| Source | `ofl/aleo/Aleo[wght].ttf` in https://github.com/google/fonts at commit `a926665019d3f7f25c8b1212cecbfa871e70de82` |
| Source sha256 | `62b6cb49b7b087b341f0307ea3bc871a9690d8947691206ab025d149b8f6ed6f` |
| Weight | the 400 instance (fontTools 4.69.1), version 2.001 |
| Subset | the characters of `PenguinHarness`, default layout features (kerning), no hinting |
| Stroke | 0.0128 em on each side, round joins, united with every outline (skia-pathops 0.9.2); advances unchanged |
| Line metrics | ascent and descent set so that the capitals stand in the middle of the line |
| `aleo-brand.woff2` | 2,132 bytes, sha256 `f42cbbb631f905fec40d3321ebab997f72fd08167275a28628f4cafd5cdaeb57` (brotli 1.2.0) |
| `OFL.txt` sha256 | `f13013bb1f4887b67240ec2ec5754ef968a3753ada1e538b598eae375cf74273` |

`packages/ui/scripts/build-aleo-brand.py` writes the WOFF2 from the source file and checks the
source's checksum on the way; do not edit the file by hand. From the repository root:

```sh
uv run packages/ui/scripts/build-aleo-brand.py '<path>/Aleo[wght].ttf'           # rebuild
uv run packages/ui/scripts/build-aleo-brand.py '<path>/Aleo[wght].ttf' --check   # compare only
```

The script's docstring shows how to fetch the source at the pinned commit.
