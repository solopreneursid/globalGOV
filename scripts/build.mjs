import { existsSync, mkdirSync, copyFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { openStore, exportCatalogue, emptyCatalogue } from '../src/store.mjs';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const dbPath = join(root, 'var/globalgov.sqlite');
mkdirSync(dist, { recursive:true });
for (const file of ['index.html','style.css','app.mjs','dates.mjs']) copyFileSync(join(root,'web',file),join(dist,file));
let catalogue = emptyCatalogue();
if (existsSync(dbPath)) {
  const db = openStore(dbPath);
  try { catalogue = exportCatalogue(db); } finally { db.close(); }
}
writeFileSync(join(dist,'catalogue.json'),JSON.stringify(catalogue));
writeFileSync(join(dist,'_headers'),`/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Permissions-Policy: geolocation=(), camera=(), microphone=()\n  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'\n  X-Robots-Tag: noindex, nofollow\n`);
console.log(`Built ${catalogue.opportunities.length} opportunities from ${catalogue.sources.length} successful sources in dist/.`);
