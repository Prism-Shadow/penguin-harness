#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.0", "skia-pathops==0.9.2"]
# ///
"""
The brand-name face: Aleo Regular (400) with a thin round-joined stroke merged into its outlines,
cut down to the letters of "PenguinHarness".

The stroke makes the letters a little heavier and rounds the corners of their slab serifs. The
header of the landing page, the docs and the gallery sets the product name in this face, and the
logo kit (`assets/logo/`) draws the name from the very same outlines. The rest of the sites keep the
system font stack, so the package ships only the glyphs the name needs, in one small WOFF2:
`src/fonts/aleo/aleo-brand.woff2`.

Source: `ofl/aleo/Aleo[wght].ttf` in https://github.com/google/fonts at commit SOURCE_COMMIT below
(Aleo by the Aleo Project Authors, SIL OFL 1.1, no Reserved Font Name). The script refuses any
other file (SOURCE_SHA256). It runs three steps:

1. The weight-400 static instance, made by fontTools' instancer.
2. A subset of that instance to the characters of TEXT. Advances and the default-on layout features
   (kerning among them) are kept, and so is every name record except the family names, which say
   "Aleo Brand": the file still carries the copyright notice and the licence fields. Hinting goes,
   because the outlines it was written for change in the next step.
3. Every outline is united with its own stroke: STROKE em on each side, round joins. The vertical
   metrics then put the capitals in the middle of the line, so the name stands level with an icon
   it is centred beside.

The face is reproducible byte for byte: SOURCE_DATE_EPOCH is the source commit's date
(2026-04-24T09:50:32Z) and stands as the file's modification time.

Usage, from the repository root:

  uv run packages/ui/scripts/build-aleo-brand.py <Aleo[wght].ttf>             rebuild the WOFF2
  uv run packages/ui/scripts/build-aleo-brand.py <Aleo[wght].ttf> --check     exit 1 if it differs
  uv run packages/ui/scripts/build-aleo-brand.py <Aleo[wght].ttf> --ttf <out> also write the face as
                                                                 TTF, which assets/scripts/build.mjs
                                                                 reads; never commit it

Fetch the source at the pinned commit, for example:

  curl -fL -o 'Aleo[wght].ttf' \\
    https://raw.githubusercontent.com/google/fonts/<SOURCE_COMMIT>/ofl/aleo/Aleo%5Bwght%5D.ttf
"""

from __future__ import annotations

import argparse
import hashlib
import io
import os
import sys
from pathlib import Path

SOURCE_DATE_EPOCH = "1777024232"  # the source commit's date
os.environ["SOURCE_DATE_EPOCH"] = SOURCE_DATE_EPOCH  # read by fontTools when it stamps a font

import pathops
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

PACKAGE_DIR = Path(__file__).resolve().parent.parent
OUT_FILE = PACKAGE_DIR / "src" / "fonts" / "aleo" / "aleo-brand.woff2"

SOURCE_COMMIT = "a926665019d3f7f25c8b1212cecbfa871e70de82"
SOURCE_SHA256 = "62b6cb49b7b087b341f0307ea3bc871a9690d8947691206ab025d149b8f6ed6f"
WEIGHT = 400
STROKE = 0.0128  # em, on each side of the outline
TEXT = "PenguinHarness"
FAMILY = "Aleo Brand"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def cut(font: TTFont) -> None:
    """Step 2: only the glyphs of TEXT."""
    options = subset.Options()
    options.name_IDs = ["*"]  # copyright, licence description and URL included
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.hinting = False
    options.recalc_timestamp = False
    options.harfbuzz_repacker = False  # the same packing whether or not uharfbuzz is installed
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=TEXT)
    subsetter.subset(font)


def rename(font: TTFont) -> None:
    names = {1: FAMILY, 3: f"{FAMILY} {sha256(TEXT.encode())[:8]}", 4: FAMILY, 6: "AleoBrand"}
    name = font["name"]
    name.names = [record for record in name.names if record.nameID not in (16, 17, 25)]
    for record in name.names:
        if record.nameID in names:
            record.string = names[record.nameID]


def embolden(font: TTFont) -> None:
    """Step 3: each outline united with its round-joined stroke, on the same advance."""
    width = 2 * STROKE * font["head"].unitsPerEm
    glyph_set = font.getGlyphSet()
    glyf = font["glyf"]
    drawn = {}
    for glyph_name in font.getGlyphOrder():
        outline = pathops.Path()
        glyph_set[glyph_name].draw(outline.getPen(glyphSet=glyph_set))
        outline.simplify(fix_winding=True)
        stroke = pathops.Path(outline)
        stroke.stroke(width, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
        stroke.convertConicsToQuads()
        merged = pathops.op(outline, stroke, pathops.PathOp.UNION, fix_winding=True)
        pen = TTGlyphPen(None)
        merged.draw(pen)
        drawn[glyph_name] = pen.glyph(round=round)
    for glyph_name, glyph in drawn.items():
        glyph.recalcBounds(glyf)
        glyf[glyph_name] = glyph
        advance, _ = font["hmtx"][glyph_name]
        font["hmtx"][glyph_name] = (advance, glyph.xMin)


def centre_capitals(font: TTFont) -> None:
    """Ascent and descent of the same sum as before, with the capital H in the middle."""
    hhea, os2 = font["hhea"], font["OS/2"]
    height = hhea.ascent - hhea.descent
    capital = font["glyf"][font.getBestCmap()[ord("H")]]
    hhea.ascent = round((height + capital.yMax + capital.yMin) / 2)
    hhea.descent = hhea.ascent - height
    os2.sCapHeight = capital.yMax
    os2.sTypoAscender, os2.sTypoDescender = hhea.ascent, hhea.descent
    os2.usWinAscent, os2.usWinDescent = hhea.ascent, -hhea.descent


def save(font: TTFont, flavor: str | None) -> bytes:
    font.flavor = flavor
    out = io.BytesIO()
    font.save(out, reorderTables=False)
    return out.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description="Build the brand-name face from Aleo.")
    parser.add_argument("source", type=Path, help="Aleo[wght].ttf from google/fonts")
    parser.add_argument("--check", action="store_true", help="compare with the committed file")
    parser.add_argument("--ttf", type=Path, help="also write the face as TTF, for the logo kit")
    args = parser.parse_args()

    source = args.source.read_bytes()
    if sha256(source) != SOURCE_SHA256:
        sys.exit(
            f"build-aleo-brand: {args.source} is not Aleo[wght].ttf at google/fonts "
            f"{SOURCE_COMMIT} (sha256 {sha256(source)}, expected {SOURCE_SHA256})"
        )
    font = instancer.instantiateVariableFont(
        TTFont(io.BytesIO(source)), {"wght": WEIGHT}, updateFontNames=True
    )
    cut(font)
    rename(font)
    embolden(font)
    centre_capitals(font)
    ttf = save(font, None)
    # From the TTF's own bytes, so the two files hold one face.
    woff2 = save(TTFont(io.BytesIO(ttf), recalcTimestamp=False), "woff2")
    em = font["head"].unitsPerEm
    advances = sum(font["hmtx"][font.getBestCmap()[ord(char)]][0] for char in TEXT)
    print(f"advances of {TEXT!r}: {advances} of {em} units")
    print(f"{OUT_FILE.relative_to(PACKAGE_DIR)}  sha256 {sha256(woff2)}  {len(woff2)} bytes")

    if args.ttf:
        args.ttf.write_bytes(ttf)
        print(f"{args.ttf}  sha256 {sha256(ttf)}  {len(ttf)} bytes")
    if args.check:
        if not OUT_FILE.exists() or OUT_FILE.read_bytes() != woff2:
            sys.exit(f"build-aleo-brand: {OUT_FILE.relative_to(PACKAGE_DIR)} differs; rebuild it")
        print("build-aleo-brand: up to date")
        return
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_bytes(woff2)


if __name__ == "__main__":
    main()
