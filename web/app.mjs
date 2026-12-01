import { dateHasPassed } from './dates.mjs';

const $ = (selector) => document.querySelector(selector);
const KEY = 'globalgov.career-list.v1';
const PAGE = 20;
let catalogue = { sources: [], opportunities: [] };
let saved = readSaved();
let search = '';
let shown = PAGE;

function readSaved() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(saved)); return true; }
  catch { alert('Your browser could not save this change. Check browser storage settings.'); return false; }
}
function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined && content !== null) node.textContent = String(content);
  return node;
}
function link(label, url) {
  let parsed;
  try { parsed = new URL(url); } catch { return el('span', '', label); }
  if (parsed.protocol !== 'https:' || !['data.cityofnewyork.us','cityjobs.nyc.gov'].includes(parsed.hostname)) return el('span', '', label);
  const a = el('a', '', label); a.href = parsed.href; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
}
function displayDate(date, dateOnly = false) {
  if (!date) return 'Not provided';
  const parsed = new Date(dateOnly ? `${date}T12:00:00Z` : date);
  if (Number.isNaN(parsed.valueOf())) return 'Not provided';
  return new Intl.DateTimeFormat('en', { year:'numeric', month:'short', day:'numeric', timeZone:'UTC' }).format(parsed);
}
function saveRecord(record) {
  const old = saved[record.id];
  if (old) {
    if ((old.note || old.stage && old.stage !== 'saved' || old.check && old.check !== 'unanswered') && !confirm('Remove this opportunity and its notes from your list?')) return;
    delete saved[record.id];
  } else {
    saved[record.id] = { title:record.title, organization:record.organization, reference:record.reference, stage:'saved', check:'unanswered', note:'' };
  }
  if (!persist()) { if (old) saved[record.id] = old; else delete saved[record.id]; }
  render();
}
function saveField(id, field, value) {
  if (!saved[id]) return;
  const previous = saved[id][field]; saved[id][field] = value;
  if (!persist()) saved[id][field] = previous;
}
function addSection(parent, title, value) {
  parent.append(el('h4','',title),el('p','',value || 'Not provided in this source. Check the official recruitment information.'));
}
function addSelect(parent, id, label, field, options) {
  const labelNode = el('label','',label);
  const select = document.createElement('select');
  for (const [value, title] of options) { const option = el('option','',title); option.value = value; select.append(option); }
  select.value = saved[id]?.[field] || options[0][0];
  select.addEventListener('change', () => saveField(id, field, select.value));
  labelNode.append(select); parent.append(labelNode);
}
function sourceInfo(source) {
  if (!source) return 'No source has been collected yet.';
  const age = Math.max(0, Date.now() - Date.parse(source.sourceVersion));
  const stale = !Number.isFinite(age) || age > 14 * 86400000;
  return `${stale ? 'Source may be out of date. ' : ''}Dataset updated ${displayDate(source.sourceVersion)}; checked ${displayDate(source.observedAt)}.${source.quarantinedCount ? ` ${source.quarantinedCount} conflicting reference(s) withheld.` : ''}`;
}
function card(record, unavailable = false) {
  const box = el('article','opportunity');
  const top = el('div','card-top');
  const intro = el('div');
  intro.append(el('p','org-line',record.organization || 'Public-sector organization'),el('h3','',record.title || 'Saved opportunity'));
  const button = el('button','save',saved[record.id] ? 'Saved ✓' : 'Save');
  button.type='button'; button.setAttribute('aria-pressed',String(Boolean(saved[record.id])));
  button.setAttribute('aria-label',`${saved[record.id] ? 'Remove' : 'Save'} ${record.title || 'opportunity'}`);
  button.addEventListener('click',() => saveRecord(record));
  top.append(intro,button); box.append(top);
  if (unavailable) {
    box.append(el('p','callout','This saved opportunity is not in the current catalogue. Its status is unknown; check the official portal.'));
  } else {
    const meta = el('div','meta');
    meta.append(el('span','pill',record.location || record.jurisdiction || 'Location not provided'));
    if (record.deadlineDate) {
      const past = dateHasPassed(record.deadlineDate);
      meta.append(el('span',past ? 'pill warn' : 'pill',past ? `Date passed ${displayDate(record.deadlineDate,true)} — check source` : `Posted until ${displayDate(record.deadlineDate,true)}`));
    }
    else meta.append(el('span','pill warn',record.deadlineRaw ? `Date: ${record.deadlineRaw}` : 'No fixed date provided'));
    if (record.employment) meta.append(el('span','pill',record.employment));
    box.append(meta);
  }
  const bottom = el('div','card-bottom');
  bottom.append(el('span','reference',`Reference ${record.reference || 'not provided'} · ${unavailable ? 'Saved on this device' : 'Official dataset'}`));
  if (!unavailable) bottom.append(link('View official source',record.evidenceUrl));
  box.append(bottom);
  const details = el('details','details');
  details.append(el('summary','',unavailable ? 'Your notes and status' : 'See requirements and next steps'));
  const content = el('div','detail-content');
  if (!unavailable) {
    addSection(content,'Requirements from the source',record.requirements);
    if (record.residency) addSection(content,'Residency information',record.residency);
    if (record.description) addSection(content,'About the role',record.description);
    if (record.salaryFrom || record.salaryTo) addSection(content,'Salary information',[record.salaryFrom,record.salaryTo].filter(Boolean).join(' – ') + (record.salaryFrequency ? ` (${record.salaryFrequency})` : ''));
    addSection(content,'How to apply',record.instructions || 'Search for the reference number on the official careers portal.');
    const official = el('p'); official.append(link('Open official careers portal',record.applyUrl)); content.append(official);
    content.append(el('p','callout','The source may update weekly. A listing in this dataset does not guarantee that applications are still open. Confirm dates, eligibility and instructions on the official portal.'));
    const eventLabels={first_seen:'First seen in the dataset',changed:'Source details changed',not_seen:'No longer seen in the dataset',returned:'Seen again in the dataset',conflicted:'Conflicting source records withheld'};
    if (record.observations?.length) {
      content.append(el('h4','','Dataset observations'));
      const list=el('ul'); for(const observation of record.observations){if(eventLabels[observation.type]) list.append(el('li','',`${eventLabels[observation.type]}: ${displayDate(observation.observedAt)}`));} content.append(list);
    }
    const src = catalogue.sources.find(s => s.id === record.sourceId);
    content.append(el('p','reference',`${sourceInfo(src)} Source: NYC Department of Citywide Administrative Services. We select external postings, normalize fields and compare observations.`));
  }
  if (saved[record.id]) {
    content.append(el('h4','','Your private notes'));
    content.append(el('p','','Your own assessment is a reminder, not a decision about eligibility.'));
    addSelect(content,record.id,'My requirements check','check', [['unanswered','Not checked'],['yes','I believe I meet them'],['no','I believe I do not meet them'],['unsure','I need more information']]);
    addSelect(content,record.id,'My application stage','stage', [['saved','Saved'],['applied','Applied'],['assessment','Assessment or interview'],['finished','Finished']]);
    const label = el('label','','Notes (stored only in this browser)');
    const area = document.createElement('textarea'); area.maxLength=2000; area.value=typeof saved[record.id].note==='string' ? saved[record.id].note : '';
    area.addEventListener('change',()=>saveField(record.id,'note',area.value)); label.append(area); content.append(label);
  } else if (!unavailable) content.append(el('p','callout','Save this opportunity to add your own notes and requirements check on this device.'));
  details.append(content); box.append(details); return box;
}
function empty(title, message) { const div=el('div','empty'); div.append(el('h3','',title),el('p','',message)); return div; }
function updateSourceSummary() {
  const source = catalogue.sources[0];
  $('#source-summary').textContent = source ? sourceInfo(source) : 'No successfully collected source yet.';
}
function render() {
  $('#saved-count').textContent = String(Object.keys(saved).length);
  const showSaved = $('#view').value === 'saved';
  const country = $('#country').value, deadline = $('#deadline').value;
  const words = search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  let records = catalogue.opportunities.filter(r => {
    if (showSaved && !saved[r.id]) return false;
    if (country && r.country !== country) return false;
    if (deadline === 'known' && !r.deadlineDate || deadline === 'unknown' && r.deadlineDate) return false;
    const haystack = [r.title,r.organization,r.location,r.category,r.reference,r.requirements].join(' ').toLocaleLowerCase();
    return words.every(word=>haystack.includes(word));
  }).sort((a,b) => (b.postedDate || '').localeCompare(a.postedDate || '') || a.title.localeCompare(b.title));
  const ids = new Set(catalogue.opportunities.map(x => x.id));
  const unavailable = showSaved && !country && !deadline && !words.length ? Object.entries(saved).filter(([id])=>!ids.has(id)).map(([id,value])=>({id,...value,unavailable:true})) : [];
  records = records.concat(unavailable);
  const count = records.length;
  $('#result-count').textContent = `${count} ${count === 1 ? 'opportunity' : 'opportunities'}${showSaved ? ' in your list' : ' in this catalogue'}`;
  const container = $('#results'); container.replaceChildren();
  if (!count) {
    if (showSaved) container.append(empty('Your list is quiet for now','Save an opportunity to keep it here, or clear your filters.'));
    else if (!catalogue.sources.length) container.append(empty('Opportunities are not available yet','A verified source needs a successful collection before results can appear here.'));
    else container.append(empty('No matches found','Try a different search or clear your filters.'));
  } else for (const record of records.slice(0,shown)) container.append(card(record,Boolean(record.unavailable)));
  $('#more').hidden = count <= shown;
  updateSourceSummary();
}
function resetFilters() { $('#search').value=''; search=''; $('#country').value=''; $('#deadline').value=''; $('#view').value='all'; shown=PAGE; render(); }
$('#search-form').addEventListener('submit',event=>{ event.preventDefault();search=$('#search').value;shown=PAGE;render();$('#main').scrollIntoView({behavior:'smooth'}); });
for (const name of ['country','deadline','view']) $(`#${name}`).addEventListener('change',()=>{shown=PAGE;render();});
$('#reset').addEventListener('click',resetFilters);
$('#more').addEventListener('click',()=>{shown+=PAGE;render();});
$('#show-saved').addEventListener('click',()=>{resetFilters();$('#view').value='saved';render();$('#main').scrollIntoView({behavior:'smooth'});});

async function init() {
  try {
    const response = await fetch('./catalogue.json',{cache:'no-store'});
    if (!response.ok) throw new Error('Catalogue unavailable');
    const data = await response.json();
    if (data.schemaVersion !== 1 || !Array.isArray(data.sources) || !Array.isArray(data.opportunities)) throw new Error('Invalid catalogue');
    catalogue=data;
    for (const country of [...new Set(data.opportunities.map(x=>x.country).filter(x=>typeof x==='string' && x))].sort()) {
      const option=el('option','',country);option.value=country;$('#country').append(option);
    }
  } catch {
    $('#source-summary').textContent='Catalogue could not be loaded.';
    $('#result-count').textContent='Unable to load opportunities';
    $('#results').replaceChildren(empty('We could not load the catalogue','Please try again later. Your saved list is still on this device.'));
    $('#saved-count').textContent=String(Object.keys(saved).length);
    return;
  }
  render();
}
init();
