import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeNYC, digest } from '../src/domain.mjs';
import { splitCatalogue } from '../src/catalogue.mjs';

const row=normalizeNYC({job_id:'77',posting_type:'External',business_title:'Analyst',agency:'CITY',minimum_qual_requirements:'An evidence-linked qualification.',residency_requirement:'Residency rules apply.',job_description:'A long original description.',to_apply:'Apply online.'});
const input = item => ({schemaVersion:1,generatedAt:'2026-12-01T00:00:00Z',sources:[],opportunities:[{...item,observations:[{type:'first_seen',observedAt:'2026-12-01T00:00:00Z',changedFields:[]}]}]});
test('the small catalogue exposes no full notice and links to content-addressed evidence',()=>{
  const {index,details}=splitCatalogue(input(row));
  assert.equal(index.schemaVersion,2);
  assert.equal(index.opportunities.length,1);
  assert.equal(JSON.stringify(index).includes('An evidence-linked qualification.'),false);
  const summary=index.opportunities[0];
  assert.deepEqual(summary.fullTextSignatures,row.fullTextSignatures);
  const detail=JSON.parse(details.get(summary.detailPath));
  assert.equal(detail.requirements,'An evidence-linked qualification.');
  assert.equal(detail.id,summary.id);
  assert.equal(detail.contentHash,summary.contentHash);
  assert.equal(summary.detailPath,`details/${digest(detail)}.json`);
});
test('different public observations produce distinct immutable detail paths',()=>{
  const first=splitCatalogue(input(row)).index.opportunities[0].detailPath;
  const later=input(row);
  later.opportunities[0].observations.push({type:'returned',observedAt:'2026-12-02T00:00:00Z',changedFields:[]});
  assert.notEqual(splitCatalogue(later).index.opportunities[0].detailPath,first);
});
test('potentially truncated source excerpts are clearly flagged',()=>{
  const item={...row,requirements:'x'.repeat(8000),description:'y'.repeat(5000)};
  const output=splitCatalogue(input(item));
  const detail=JSON.parse(output.details.get(output.index.opportunities[0].detailPath));
  assert.equal(detail.maybeShortened.requirements,true);
  assert.equal(detail.maybeShortened.description,true);
  assert.equal(detail.maybeShortened.instructions,false);
});
