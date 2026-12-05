import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { resolve, join } from 'node:path';

const [inputArg, outputArg, ...options] = process.argv.slice(2);
if (!inputArg || !outputArg || options.some(option => option !== '--text-assets') || options.length > 1) throw new Error('Usage: node scripts/build-preview-worker.mjs <verified-build-directory> <output-directory> [--text-assets]');
const textAssets = options.includes('--text-assets');
const input = resolve(inputArg), output = resolve(outputArg);
const MAX_FILE_BYTES = 12 * 1024 * 1024, MAX_TOTAL_BYTES = 64 * 1024 * 1024;
let total = 0;
const sha256 = data => createHash('sha256').update(data).digest('hex');

function readFile(name) {
  const path = join(input,name);
  if (!lstatSync(path).isFile()) throw new Error(`Not a regular file: ${name}`);
  const data = readFileSync(path);
  total += data.byteLength;
  if (data.byteLength > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) throw new Error('Preview exceeds its asset budget.');
  return data;
}

const index = readFile('index.html').toString('utf8');
const css = readFile('style.css').toString('utf8');
const catalogueBytes = readFile('catalogue.json');
const catalogue = JSON.parse(catalogueBytes.toString('utf8'));
if (catalogue.schemaVersion !== 2 || !Array.isArray(catalogue.sources) || !catalogue.sources.length || !Array.isArray(catalogue.opportunities) || !catalogue.opportunities.length || catalogue.opportunities.length > 15000) throw new Error('Preview requires a complete, nonempty catalogue.');
if (catalogue.sources.some(source => source.id !== 'nyc-jobs' || !Number.isFinite(Date.parse(source.sourceVersion)) || !Number.isFinite(Date.parse(source.observedAt)))) throw new Error('Preview contains an unverified source or source date.');
if (!index.includes('<body>') || !index.includes('</body>')) throw new Error('Unexpected HTML layout.');
const banner = '<div class="preview-banner" role="status"><strong>Early hosted version.</strong> NYC listings reflect the last successful source check. Confirm each opportunity with its official source.</div>';
const bannerStyle = '\n.preview-banner{background:#164b3f;color:#fff;padding:12px 20px;text-align:center;font:600 14px/1.5 system-ui,sans-serif}.preview-banner strong{color:#d5ffe9}\n';
const bodies = new Map([
  ['/index.html',Buffer.from(index)],
  ['/country-jobs.mjs',readFile('country-jobs.mjs')],
  ['/nyc.html',Buffer.from(readFile('nyc.html').toString('utf8').replace('<body>',`<body>\n${banner}`))],
  ['/style.css',Buffer.from(css+bannerStyle)],
  ['/catalogue.json',catalogueBytes],
  ['/app.mjs',readFile('app.mjs')],
  ['/dates.mjs',readFile('dates.mjs')],
  ['/intelligence.mjs',readFile('intelligence.mjs')],
  ['/backup.mjs',readFile('backup.mjs')],
  ['/pilot.html',readFile('pilot.html')],
  ['/pilot.css',readFile('pilot.css')],
  ['/pilot-app.mjs',readFile('pilot-app.mjs')],
  ['/pilot-data.mjs',readFile('pilot-data.mjs')],
  ['/life-guide.html',readFile('life-guide.html')],
  ['/life-guide.css',readFile('life-guide.css')],
  ['/life-guide.mjs',readFile('life-guide.mjs')],
  ['/life-data.mjs',readFile('life-data.mjs')],
  ['/life-state.mjs',readFile('life-state.mjs')],
]);
const ids = new Set();
for (const record of catalogue.opportunities) {
  const path = record.detailPath;
  if (!record.id || ids.has(record.id) || record.sourceId !== 'nyc-jobs' || !/^[a-f0-9]{64}$/.test(record.contentHash || '') || !/^details\/[a-f0-9]{64}\.json$/.test(path || '')) throw new Error('Invalid catalogue identity or detail path.');
  ids.add(record.id);
  const body = readFile(path);
  if (sha256(body) !== path.slice(8,-5)) throw new Error(`Detail content hash does not match ${path}.`);
  const detail = JSON.parse(body.toString('utf8'));
  if (detail.id !== record.id || detail.contentHash !== record.contentHash) throw new Error(`Mismatched detail for ${record.id}.`);
  bodies.set(`/${path}`,body);
}
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8'};
const assets = Object.fromEntries([...bodies].map(([path,body]) => {
  const extension = path.slice(path.lastIndexOf('.'));
  if (!types[extension]) throw new Error(`Unsupported asset type: ${path}`);
  return [path,textAssets
    ? {type:types[extension],hash:sha256(body),body:body.toString('utf8')}
    : {type:types[extension],hash:sha256(body),gzip:gzipSync(body,{level:6}).toString('base64')}];
}));
mkdirSync(output,{recursive:true});
writeFileSync(join(output,'preview-assets.mjs'),`export default ${JSON.stringify(assets)};\n`,{mode:0o600});
writeFileSync(join(output,'preview-worker.mjs'),readFileSync(new URL('../src/preview-worker.mjs',import.meta.url)),{mode:0o600});
writeFileSync(join(output,'index.mjs'),"import { createPreviewHandler } from './preview-worker.mjs';\nimport assets from './preview-assets.mjs';\nexport default createPreviewHandler(assets);\n",{mode:0o600});
console.log(JSON.stringify({assets:bodies.size,opportunities:ids.size,sourceVersion:catalogue.sources[0].sourceVersion,observedAt:catalogue.sources[0].observedAt,inputBytes:total,assetFormat:textAssets ? 'text' : 'gzip',output}));
