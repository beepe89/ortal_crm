/**
 * Pixel comparison of two folders of captures (WO-012: « claude » must look as before).
 *   npx tsx scripts/compare-screenshots.ts <before-dir> <after-dir> [diff-dir]
 * Prints, per page, the share of differing pixels (threshold 0.1, anti-aliasing ignored).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const [before, after, diffDir] = process.argv.slice(2);
if (!before || !after) throw new Error("usage: compare-screenshots <before> <after> [diff]");
if (diffDir) mkdirSync(diffDir, { recursive: true });
let worst = 0;
for (const f of readdirSync(after).filter((x) => x.endsWith(".png") && !x.startsWith("nc-")).sort()) {
  const b = path.join(before, f);
  if (!existsSync(b)) { console.log(`${f.padEnd(28)} (pas de référence)`); continue; }
  const A = PNG.sync.read(readFileSync(b)), B = PNG.sync.read(readFileSync(path.join(after, f)));
  if (A.width !== B.width || A.height !== B.height) { console.log(`${f.padEnd(28)} taille différente ${A.width}×${A.height} → ${B.width}×${B.height}`); worst = 100; continue; }
  const diff = new PNG({ width: A.width, height: A.height });
  const n = pixelmatch(A.data, B.data, diff.data, A.width, A.height, { threshold: 0.1 });
  const pct = (n / (A.width * A.height)) * 100;
  worst = Math.max(worst, pct);
  if (diffDir && n) writeFileSync(path.join(diffDir, f), PNG.sync.write(diff));
  console.log(`${f.padEnd(28)} ${pct.toFixed(3)} % de pixels différents`);
}
console.log(`\npire écart : ${worst.toFixed(3)} %`);
