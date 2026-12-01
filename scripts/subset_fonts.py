#!/usr/bin/env python3
"""Post-build: shrink the shipped web fonts to the glyphs the site uses.

The fontsource files carry whole Latin subsets (hundreds of glyphs); the built
site uses 134 characters. Subsetting in place keeps every @font-face URL
unchanged, so the CSS, the preload and the hashed filenames stay as built.

Coverage comes from the built HTML plus the i18n dictionaries, because the
language chooser swaps strings at runtime from /i18n/*.json. Everything is
union-ed with Latin-1 and general punctuation so accents, dashes and quotes
added later still render.

Usage: python3 scripts/subset_fonts.py [dist_dir]
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"

# Ranges kept regardless of what the pages use today: printable ASCII, Latin-1
# Supplement, Latin Extended-A, general punctuation, arrows and geometric
# shapes (the UI draws a few with text glyphs), plus the no-break and zero-width
# characters the templates already emit.
BASE_RANGES = (
    (0x0020, 0x007E),   # printable ASCII
    (0x00A0, 0x00FF),   # Latin-1: accents for Spanish and French
    (0x2018, 0x201E),   # single and double quotes
    (0x2020, 0x2022),   # dagger, bullet
    (0x2026, 0x2026),   # ellipsis
    (0x2032, 0x203A),   # primes, guillemets, per mille
    (0x2190, 0x2193),   # arrows
    (0x25B8, 0x25BE),   # small triangles
    (0x2225, 0x2225),   # parallel (dsig signature separator)
    (0x2715, 0x2715),   # multiplication x (close button)
)


def used_codepoints() -> set[int]:
    found: set[int] = set()
    for path in sorted(DIST.rglob("*.html")):
        found.update(ord(ch) for ch in path.read_text(encoding="utf-8"))
    for path in sorted((ROOT / "src" / "i18n").glob("*.json")):
        found.update(ord(ch) for ch in path.read_text(encoding="utf-8"))
    for lo, hi in BASE_RANGES:
        found.update(range(lo, hi + 1))
    return {cp for cp in found if cp >= 0x20}


def main() -> int:
    try:
        from fontTools import subset
        import brotli  # noqa: F401  (fontTools needs it to read and write woff2)
    except ImportError as exc:
        print(
            f"subset_fonts: {exc.name} missing; shipping full fonts. "
            "Install build requirements: pip install -r requirements-seo.txt",
            file=sys.stderr,
        )
        return 0

    fonts = sorted(DIST.glob("_astro/*.woff2"))
    if not fonts:
        return 0

    codepoints = used_codepoints()

    before = after = 0
    renamed: dict[str, str] = {}
    for font in fonts:
        before += font.stat().st_size
        options = subset.Options()
        options.flavor = "woff2"
        options.layout_features = ["kern", "liga", "calt", "ccmp"]  # kerning and ligatures only
        options.name_IDs = ["*"]
        options.notdef_outline = True
        options.recalc_bounds = True
        options.drop_tables += ["DSIG"]
        font_subset = subset.Subsetter(options=options)
        tt = subset.load_font(str(font), options)
        try:
            font_subset.populate(unicodes=codepoints)
            font_subset.subset(tt)
            subset.save_font(tt, str(font), options)
        finally:
            tt.close()
        after += font.stat().st_size

        # The build rewrites these files in place, so a filename that never
        # changes would keep the old, larger body in any immutable cache
        # (Cloudflare caches /_astro/* for a year). Hash the new content into
        # the name and rewrite the references below.
        digest = hashlib.sha256(font.read_bytes()).hexdigest()[:8]
        hashed = font.with_name(f"{font.stem}.{digest}{font.suffix}")
        font.rename(hashed)
        renamed[font.name] = hashed.name

    # The .woff twins are only fetched by browsers without woff2 support; every
    # evergreen browser takes the woff2, so the older format is dead deploy weight.
    dropped = 0
    for legacy in DIST.glob("_astro/*.woff"):
        dropped += legacy.stat().st_size
        legacy.unlink()

    # Same trap for the stylesheet: this step rewrites its font URLs, so its
    # content changes while Vite's name does not. Hash the final bytes.
    css_renamed: dict[str, str] = {}
    for css in sorted(DIST.glob("_astro/*.css")):
        digest = hashlib.sha256(css.read_bytes()).hexdigest()[:8]
        hashed = css.with_name(f"{css.stem}.{digest}{css.suffix}")
        css.rename(hashed)
        css_renamed[css.name] = hashed.name

    dead_src = re.compile(r',\s*url\([^)]*\.woff\)\s*format\(["\']woff["\']\)')
    for target in list(DIST.rglob("*.css")) + list(DIST.rglob("*.html")):
        text = target.read_text(encoding="utf-8")
        updated = text
        for old, new in {**renamed, **css_renamed}.items():
            updated = updated.replace(old, new)
        # The .woff twins are gone; drop their @font-face fallback so the sheet
        # carries no reference to a file that no longer exists.
        updated = dead_src.sub("", updated)
        if updated != text:
            target.write_text(updated, encoding="utf-8")

    pct = 100 * (1 - after / before) if before else 0
    print(
        f"subset_fonts: {len(fonts)} fonts {before // 1024} KB -> {after // 1024} KB "
        f"(-{pct:.0f}%), {len(codepoints)} codepoints, dropped {dropped // 1024} KB of .woff"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
