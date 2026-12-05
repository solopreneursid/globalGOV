import { existsSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore, exportCatalogue, emptyCatalogue } from '../src/store.mjs';
import { splitCatalogue } from '../src/catalogue.mjs';

const projectRoot = resolve(import.meta.dirname, '..');

export function buildSite({ dbPath = join(projectRoot, 'var/globalgov.sqlite'), outDir = join(projectRoot, 'dist'), appRoot = projectRoot } = {}) {
  const outputDir = resolve(outDir);
  mkdirSync(dirname(outputDir), { recursive: true });
  const stage = mkdtempSync(join(dirname(outputDir), '.site-build-'));
  const previous = `${stage}-previous`;
  let movedPrevious = false;

  try {
    for (const file of ['index.html','nyc.html','country-jobs.mjs', 'style.css', 'app.mjs', 'dates.mjs', 'intelligence.mjs', 'backup.mjs', 'pilot.html', 'pilot.css', 'pilot-app.mjs', 'pilot-data.mjs', 'life-guide.html', 'life-guide.css', 'life-guide.mjs', 'life-data.mjs', 'life-state.mjs']) copyFileSync(join(appRoot, 'web', file), join(stage, file));
    let catalogue = emptyCatalogue();
    if (existsSync(dbPath)) {
      const db = openStore(dbPath);
      try { catalogue = exportCatalogue(db); } finally { db.close(); }
    }
    const output = splitCatalogue(catalogue);
    mkdirSync(join(stage, 'details'));
    for (const [path, content] of output.details) writeFileSync(join(stage, path), content);
    writeFileSync(join(stage, 'catalogue.json'), JSON.stringify(output.index));
    writeFileSync(join(stage, '_headers'), `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Permissions-Policy: geolocation=(), camera=(), microphone=()\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  X-Robots-Tag: noindex, nofollow\n\n/details/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
    if (existsSync(outputDir)) { renameSync(outputDir, previous); movedPrevious = true; }
    try { renameSync(stage, outputDir); }
    catch (error) { if (movedPrevious) renameSync(previous, outputDir); throw error; }
    if (movedPrevious) rmSync(previous, { recursive: true, force: true });
    return { opportunities: output.index.opportunities.length, sources: output.index.sources.length, outDir: outputDir };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildSite();
  console.log(`Built ${result.opportunities} opportunities from ${result.sources} successful sources in dist/.`);
}
