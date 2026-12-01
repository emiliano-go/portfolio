#!/usr/bin/env python3
"""Fail the build when the shipped fonts are not the subsetted ones.

`scripts/subset_fonts.py` rewrites dist/_astro/*.woff2 to the glyphs the site
uses and deletes the .woff twins. If the post-build step is skipped, the full
fontsource files ship instead and the page carries ~30 KB more than it needs.
This check makes that regression loud, the same way check_content.py guards the
localized case studies.

Usage: python3 scripts/check_fonts.py [dist_dir]
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

# Four subsetted faces (two Inter, two Barlow Condensed) total ~60 KB; the
# unsubsetted fontsource faces total 74 KB without IBM Plex Mono.
MAX_TOTAL_KB = 80


def main() -> int:
    fonts = sorted(DIST.glob("_astro/*.woff2"))
    legacy = sorted(DIST.glob("_astro/*.woff"))
    problems: list[str] = []

    if not fonts:
        problems.append("no woff2 files in dist/_astro (font step did not run?)")
    else:
        total = sum(f.stat().st_size for f in fonts) // 1024
        if total > MAX_TOTAL_KB:
            problems.append(
                f"woff2 total is {total} KB, over the {MAX_TOTAL_KB} KB budget: "
                "run scripts/subset_fonts.py (postbuild) before shipping"
            )

    if legacy:
        problems.append(
            f"{len(legacy)} legacy .woff files in dist/_astro: every browser that "
            "reads woff2 skips them, so they are deploy weight only"
        )

    for problem in problems:
        print(f"fonts: {problem}", file=sys.stderr)
    if problems:
        return 1
    print(f"fonts: {len(fonts)} subsetted faces, {sum(f.stat().st_size for f in fonts) // 1024} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
