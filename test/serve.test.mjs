import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../scripts/build.mjs';
import { createPreviewServer } from '../scripts/serve.mjs';

test('the local preview serves the application and every imported module without exposing private paths', async t => {
  const root = mkdtempSync(join(tmpdir(), 'globalgov-server-'));
  const site = join(root, 'site');
  buildSite({ dbPath: join(root, 'missing.sqlite'), outDir: site });
  const server = createPreviewServer(site);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    rmSync(root, { recursive: true, force: true });
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  assert.equal((await fetch(`${origin}/`)).status, 200);
  const app = await fetch(`${origin}/app.mjs`);
  assert.equal(app.status, 200);
  const imports = [...(await app.text()).matchAll(/from\s+['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
  assert.ok(imports.includes('backup.mjs'));
  for (const name of imports) {
    const response = await fetch(`${origin}/${name}`);
    assert.equal(response.status, 200, `${name} must be available for the browser to start the app`);
    assert.match(response.headers.get('content-type'), /^text\/javascript/);
  }
  const pilot=await fetch(`${origin}/pilot.html`);
  assert.equal(pilot.status,200);
  const pilotScript=await fetch(`${origin}/pilot-app.mjs`);
  assert.equal(pilotScript.status,200);
  assert.equal((await fetch(`${origin}/pilot-data.mjs`)).status,200);
  assert.equal((await fetch(`${origin}/pilot.css`)).status,200);
  for (const name of ['life-guide.html','life-guide.css','life-guide.mjs','life-data.mjs','life-state.mjs']) {
    assert.equal((await fetch(`${origin}/${name}`)).status,200, `${name} must be available to the guide`);
  }
  assert.equal((await fetch(`${origin}/globalgov.sqlite`)).status, 404);
  assert.equal((await fetch(`${origin}/`, { method: 'POST' })).status, 405);
});
