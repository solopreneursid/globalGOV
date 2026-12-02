import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifySeed } from '../scripts/verify-seed.mjs';

test('a seed must match the independently supplied database digest',async t=>{
  const root=mkdtempSync(join(tmpdir(),'globalgov-seed-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const bytes=Buffer.from('a checkpoint database');
  const hash=createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(root,'globalgov.sqlite'),bytes);
  writeFileSync(join(root,'manifest.json'),JSON.stringify({format:'globalgov-nyc-checkpoint',schemaVersion:1,databaseSha256:hash,sourceVersion:'2026-12-01',observedAt:'2026-12-02',rowCount:2}));
  assert.deepEqual(await verifySeed({checkpointDir:root,expectedSha:hash}),{sourceVersion:'2026-12-01',observedAt:'2026-12-02',rowCount:2});
  await assert.rejects(verifySeed({checkpointDir:root,expectedSha:'b'.repeat(64)}),/manifest does not match/);
  writeFileSync(join(root,'globalgov.sqlite-wal'),'unapplied journal');
  await assert.rejects(verifySeed({checkpointDir:root,expectedSha:hash}),/additional SQLite journal data/);
  rmSync(join(root,'globalgov.sqlite-wal'));
  writeFileSync(join(root,'globalgov.sqlite'),'modified checkpoint');
  await assert.rejects(verifySeed({checkpointDir:root,expectedSha:hash}),/database does not match/);
  await assert.rejects(verifySeed({checkpointDir:root,expectedSha:'invalid'}),/trusted checkpoint/);
});
