#!/usr/bin/env node
// Post-build: shrink the inline SVG in the built pages.
//
// The markup is already whitespace-tight (Astro strips it), so the weight is
// path geometry: coordinate precision and repeated commands. svgo rewrites
// those at a precision that is invisible at the sizes the icons are drawn
// (16-24 px), while ids, classes and Astro's scoping attributes are kept
// because the scoped CSS and the theme toggle select on them.
//
// Usage: node scripts/minify_svg.mjs [dist_dir]
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { optimize } from 'svgo';

const DIST = resolve(process.argv[2] ?? 'dist');

const CONFIG = {
  multipass: true,
  floatPrecision: 1,
  plugins: [
    {
      name: 'preset-default',
      params: {
        overrides: {
          cleanupIds: false,                 // ids are selected by the theme toggle
          removeUnknownsAndDefaults: false,  // keeps data-astro-cid-* (scoped CSS)
          convertShapeToPath: false,         // keeps circles/rects readable
          collapseGroups: false,
        },
      },
    },
  ],
};

async function* htmlFiles(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    else if (entry.name.endsWith('.html')) yield path;
  }
}

let before = 0;
let after = 0;
let blocks = 0;

for await (const file of htmlFiles(DIST)) {
  const html = await readFile(file, 'utf8');
  let changed = false;
  const next = html.replace(/<svg\b[\s\S]*?<\/svg>/g, (svg) => {
    blocks += 1;
    before += svg.length;
    try {
      const result = optimize(svg, { path: file, ...CONFIG });
      if (!result.data.startsWith('<svg')) return svg;
      after += result.data.length;
      changed = true;
      return result.data;
    } catch {
      after += svg.length;
      return svg;
    }
  });
  if (changed) await writeFile(file, next);
}

const kb = (n) => Math.round(n / 1024);
const pct = before ? Math.round(100 * (1 - after / before)) : 0;
console.log(`minify_svg: ${blocks} inline SVG ${kb(before)} KB -> ${kb(after)} KB (-${pct}%)`);
