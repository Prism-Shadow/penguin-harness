#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.0"]
# ///
"""
The public sites' brand-name face: Sora SemiBold (600), cut down to the letters of "PenguinHarness".

The header of the landing page, the docs and the gallery sets the product name in Sora SemiBold,
as the logo kit does (`assets/logo/`). The rest of the sites keep the system font stack, so the
package ships only the glyphs the name needs, in one small WOFF2:
`src/fonts/sora/sora-600-brand.woff2`.

Source: `ofl/sora/Sora[wght].ttf` in https://github.com/google/fonts at commit SOURCE_COMMIT below
(Sora by the Sora Project Authors, SIL OFL 1.1, no Reserved Font Name). The script refuses any
other file (SOURCE_SHA256). It runs two steps:

1. The weight-600 static instance, made by fontTools' instancer exactly as on the command line:

     SOURCE_DATE_EPOCH=1777024232 \
       fonttools varLib.instancer 'Sora[wght].ttf' wght=600 --update-name-table -o Sora-SemiBold.ttf

   SOURCE_DATE_EPOCH is the source commit's date (2026-04-24T09:50:32Z), so the instance's
   head.modified, and with it every byte, is reproducible. The logo kit (`assets/logo/`) sets its
   name from this very instance; INSTANCE_SHA256 pins it, so the two can never drift apart.

2. A subset of that instance to the characters of TEXT, written as WOFF2. Every glyph it keeps is
   copied unchanged (outline, hinting, metrics); the default-on layout features (kerning among
   them) are kept for those glyphs, and every name record is kept, so the file still carries the
   copyright notice and the licence fields.

The static TTF is never written into the repository.

Usage, from the repository root:

  uv run packages/ui/scripts/build-sora-brand.py <Sora[wght].ttf>           rebuild the WOFF2
  uv run packages/ui/scripts/build-sora-brand.py <Sora[wght].ttf> --check   exit 1 if it differs

Fetch the source at the pinned commit, for example:

  git init gf && cd gf && git remote add origin https://github.com/google/fonts
  git fetch --depth 1 --filter=blob:none origin <SOURCE_COMMIT>
  git checkout <SOURCE_COMMIT> -- ofl/sora
"""

from __future__ import annotations

import argparse
import hashlib
import io
import os
import subprocess
import sys
import tempfile
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

PACKAGE_DIR = Path(__file__).resolve().parent.parent
OUT_FILE = PACKAGE_DIR / "src" / "fonts" / "sora" / "sora-600-brand.woff2"

SOURCE_COMMIT = "a926665019d3f7f25c8b1212cecbfa871e70de82"
SOURCE_SHA256 = "84ff7096ae3ec6c8be47d906d1a0ba4de7f2ce78c615275c77301964a316e16c"
SOURCE_DATE_EPOCH = "1777024232"  # the source commit's date
INSTANCE_SHA256 = "6db0c33e51bf3d1e8281fcf44bdff3d449aa36e1047cdf8fdc1e66d07ac04462"
WEIGHT = 600
TEXT = "PenguinHarness"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def instantiate(source: Path) -> bytes:
    """Step 1: the static instance, through the instancer's own command line."""
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "Sora-SemiBold.ttf"
        subprocess.run(
            [
                sys.executable,
                "-m",
                "fontTools.varLib.instancer",
                str(source),
                f"wght={WEIGHT}",
                "--update-name-table",
                "-o",
                str(out),
            ],
            check=True,
            env={**os.environ, "SOURCE_DATE_EPOCH": SOURCE_DATE_EPOCH},
        )
        return out.read_bytes()


def subset_options() -> subset.Options:
    options = subset.Options()
    options.flavor = "woff2"
    options.name_IDs = ["*"]  # copyright, licence description and URL included
    options.name_languages = ["*"]
    options.notdef_outline = True
    options.hinting = True
    options.recalc_bounds = False
    options.recalc_timestamp = False
    options.harfbuzz_repacker = False  # the same packing whether or not uharfbuzz is installed
    return options


def cut(instance: bytes) -> bytes:
    """Step 2: the glyphs of TEXT, as WOFF2."""
    options = subset_options()
    font = TTFont(io.BytesIO(instance), recalcTimestamp=False)
    subsetter = subset.Subsetter(options)
    subsetter.populate(text=TEXT)
    subsetter.subset(font)
    font.flavor = options.flavor
    out = io.BytesIO()
    font.save(out, reorderTables=False)
    return out.getvalue()


def main() -> None:
    parser = argparse.ArgumentParser(description="Cut the sites' Sora brand-name face.")
    parser.add_argument("source", type=Path, help="Sora[wght].ttf from google/fonts")
    parser.add_argument("--check", action="store_true", help="compare with the committed file")
    args = parser.parse_args()

    source = args.source.read_bytes()
    if sha256(source) != SOURCE_SHA256:
        sys.exit(
            f"build-sora-brand: {args.source} is not Sora[wght].ttf at google/fonts "
            f"{SOURCE_COMMIT} (sha256 {sha256(source)}, expected {SOURCE_SHA256})"
        )
    instance = instantiate(args.source)
    if sha256(instance) != INSTANCE_SHA256:
        sys.exit(
            f"build-sora-brand: the weight-{WEIGHT} instance has sha256 {sha256(instance)}, "
            f"expected {INSTANCE_SHA256} (a different fontTools than the one this script pins?)"
        )
    woff2 = cut(instance)
    print(f"static instance  sha256 {sha256(instance)}  {len(instance)} bytes")
    print(f"{OUT_FILE.relative_to(PACKAGE_DIR)}  sha256 {sha256(woff2)}  {len(woff2)} bytes")

    if args.check:
        if not OUT_FILE.exists() or OUT_FILE.read_bytes() != woff2:
            sys.exit(f"build-sora-brand: {OUT_FILE.relative_to(PACKAGE_DIR)} differs; rebuild it")
        print("build-sora-brand: up to date")
        return
    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    OUT_FILE.write_bytes(woff2)


if __name__ == "__main__":
    main()
