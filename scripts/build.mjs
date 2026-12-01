import { existsSync, mkdtempSync, mkdirSync, copyFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openStore, exportCatalogue, emptyCatalogue } from '../src/store.mjs';
import { splitCatalogue } from '../src/catalogue.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const dbPath = join(root, 'var/globalgov.sqlite');
const stage = mkdtempSync(join(root, '.site-build-'));
const backup = `${stage}-previous`;
let movedPrevious = false;

try {
  for (const file of ['index.html','style.css','app.mjs','dates.mjs','intelligence.mjs']) copyFileSync(join(root,'web',file),join(stage,file));
  let catalogue = emptyCatalogue();
  if (existsSync(dbPath)) {
    const db = openStore(dbPath);
    try { catalogue = exportCatalogue(db); } finally { db.close(); }
  }
  const output = splitCatalogue(catalogue);
  mkdirSync(join(stage,'details'));
  for (const [path, content] of output.details) writeFileSync(join(stage,path),content);
  writeFileSync(join(stage,'catalogue.json'),JSON.stringify(output.index));
  writeFileSync(join(stage,'_headers'),`/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Permissions-Policy: geolocation=(), camera=(), microphone=()\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  X-Robots-Tag: noindex, nofollow\n\n/details/*\n  Cache-Control: public, max-age=31536000, immutable\n`);
  if (existsSync(dist)) { renameSync(dist,backup); movedPrevious = true; }
  try { renameSync(stage,dist); }
  catch (error) { if (movedPrevious) renameSync(backup,dist); throw error; }
  if (movedPrevious) rmSync(backup,{recursive:true,force:true});
  console.log(`Built ${output.index.opportunities.length} opportunities from ${output.index.sources.length} successful sources in dist/.`);
} finally {
  rmSync(stage,{recursive:true,force:true});
}
