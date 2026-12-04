import { dateIsUpcoming, daysUntilDate } from './dates.mjs';
import { MAX_BACKUP_BYTES, createListBackup, mergeListBackup } from './backup.mjs';
import { normalizePreferences, hasPreferences, rankOpportunity, makeBaseline, compareWithBaseline, compareUnavailable, assessmentValue, requirementsGuide, sourceFreshnessWarnings } from './intelligence.mjs';

const $ = (selector) => document.querySelector(selector);
const LIST_KEY = 'globalgov.career-list.v1';
const PREFERENCES_KEY = 'globalgov.preferences.v1';
const unreadableList = 'Your saved list could not be read safely. Existing data was not changed. Check browser storage before continuing.';
const changedList = 'Your list changed in another tab. Copy any unsaved text, then reload this page before making changes.';
const PAGE = 20;
const DETAIL_LIMIT = 131072;
const detailCache = new Map();
let catalogue = { sources: [], opportunities: [] };
let catalogueAvailable = false;
const initialList = readInitialList();
let saved = initialList.saved;
let storedListText = initialList.text;
let listBlocked = Boolean(initialList.issue);
let listIssue = initialList.issue;
let preferences = normalizePreferences(readObject(PREFERENCES_KEY));
let search = '';
let place = '';
let entryOnly = false;
let remoteOnly = false;
let shown = PAGE;
let storageWarningShown = false;

function readInitialList() {
  try {
    const text = localStorage.getItem(LIST_KEY);
    const value = text === null ? {} : JSON.parse(text);
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.values(value).some(entry => !entry || typeof entry !== 'object' || Array.isArray(entry))) throw new Error('Invalid list');
    return { saved:value, text, issue:'' };
  } catch { return { saved:{}, text:null, issue:unreadableList }; }
}
function showListIssue(message) {
  const status = $('#list-status');
  status.textContent = message;
  status.hidden = !message;
}
function blockList(message) {
  listBlocked = true;
  listIssue = message;
  showListIssue(message);
  $('#saved-count').textContent = '—';
}
function listIsCurrent() {
  if (listBlocked) { showListIssue(listIssue); return false; }
  try {
    if (localStorage.getItem(LIST_KEY) !== storedListText) { blockList(changedList); return false; }
    return true;
  } catch { blockList(unreadableList); return false; }
}
function readObject(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function currentStoredList() {
  const value = localStorage.getItem(LIST_KEY);
  if (value === null) return {};
  const parsed = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Your current list could not be read.');
  return parsed;
}
function persist(key, value) {
  if (key === LIST_KEY && !listIsCurrent()) return false;
  try {
    const text = JSON.stringify(value);
    localStorage.setItem(key, text);
    if (key === LIST_KEY) { storedListText = text; showListIssue(''); }
    return true;
  }
  catch {
    if (key === LIST_KEY) {
      showListIssue('Your latest change could not be saved. Copy any unsaved text and check browser storage.');
      return false;
    }
    if (!storageWarningShown) alert('Your browser could not save this change. Check browser storage settings.');
    storageWarningShown = true;
    return false;
  }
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
// Reviewed against the NYC employer notices on 2026-12-04. The two sites use different IDs.
const employerNotices = new Map([
  ['768347', ['Community Assistant','2027-01-15','community-assistant-in-manhattan-jid-40188']],
  ['774141', ['Assistant to the Chief of Staff to the First Deputy Mayor','2027-01-17','assistant-to-the-chief-of-staff-to-the-first-deputy-mayor-in-manhattan-jid-41775']],
  ['778656', ['Intake Worker','2027-01-18','intake-worker-in-manhattan-jid-45710']],
]);
function employerLink(record) {
  const notice=employerNotices.get(record.reference);
  if (record.sourceId==='nyc-jobs' && notice && record.title.toLowerCase()===notice[0].toLowerCase() &&
      record.deadlineDate===notice[1] && daysUntilDate(notice[1])>=0) {
    return link('Open this vacancy on NYC Jobs','https://cityjobs.nyc.gov/job/'+notice[2]);
  }
  return link('Search NYC Jobs by reference',record.applyUrl);
}
function copyReference(reference) {
  const group=el('span','copy-reference');
  const button=el('button','text-button','Copy job reference');
  button.type='button';
  const feedback=el('span');
  feedback.setAttribute('role','status');
  button.addEventListener('click',async()=>{
    try {
      await navigator.clipboard.writeText(reference);
      feedback.textContent=' Copied '+reference;
    } catch {
      feedback.textContent=' Select and copy this number: '+reference;
    }
  });
  group.append(button,feedback);
  return group;
}
function displayDate(date, dateOnly = false) {
  if (!date) return 'Not provided';
  const parsed = new Date(dateOnly ? `${date}T12:00:00Z` : date);
  if (Number.isNaN(parsed.valueOf())) return 'Not provided';
  return new Intl.DateTimeFormat('en', { year:'numeric', month:'short', day:'numeric', timeZone:'UTC' }).format(parsed);
}
function findSource(sourceId) { return catalogue.sources.find(source => source.id === sourceId); }
function saveRecord(record) {
  const old = saved[record.id];
  if (old) {
    if ((old.note || old.stage && old.stage !== 'saved' || old.check && old.check !== 'unanswered' || Object.values(old.assessments || {}).some(value=>value!=='unknown')) && !confirm('Remove this opportunity and its notes from your list?')) return;
    delete saved[record.id];
  } else {
    saved[record.id] = { title:record.title, organization:record.organization, reference:record.reference, sourceId:record.sourceId,
      stage:'saved', assessments:{}, note:'', baseline:makeBaseline(record,findSource(record.sourceId)) };
  }
  if (!persist(LIST_KEY,saved)) { if (old) saved[record.id] = old; else delete saved[record.id]; return; }
  render();
}
function saveField(id, field, value) {
  if (!saved[id]) return false;
  const previous = saved[id][field]; saved[id][field] = value;
  if (!persist(LIST_KEY,saved)) { saved[id][field] = previous; return false; }
  return true;
}
function addSection(parent, title, value, maybeShortened = false) {
  parent.append(el('h4','',title),el('p','',value || 'Not provided in this source. Check the official recruitment information.'));
  if (maybeShortened) parent.append(el('p','callout','This excerpt may be shortened. Read the complete information at the official source.'));
}
function selectInput(label, value, options, onChange) {
  const labelNode = el('label','',label);
  const select = document.createElement('select');
  for (const [optionValue, title] of options) { const option = el('option','',title); option.value = optionValue; select.append(option); }
  select.value = value;
  select.addEventListener('change', () => {
    if (onChange(select.value) === false) select.value = value;
    else value = select.value;
  });
  labelNode.append(select); return labelNode;
}
function sourceInfo(source) {
  if (!source) return 'No source has been collected yet.';
  const warnings = sourceFreshnessWarnings(source);
  return `${warnings.length ? `${warnings.join(' ')} ` : ''}Dataset updated ${displayDate(source.sourceVersion)}; checked ${displayDate(source.observedAt)}.${source.quarantinedCount ? ` ${source.quarantinedCount} conflicting reference(s) withheld.` : ''}`;
}
async function loadDetail(record) {
  if (!/^details\/[a-f0-9]{64}\.json$/.test(record.detailPath || '')) throw new Error('Invalid detail path.');
  if (detailCache.has(record.detailPath)) return detailCache.get(record.detailPath);
  const request=(async()=>{
    const response=await fetch(`./${record.detailPath}`);
    if (!response.ok) throw new Error('Details are not available.');
    const declared=Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > DETAIL_LIMIT) throw new Error('Details exceed the size limit.');
    const text=await response.text();
    if (text.length > DETAIL_LIMIT) throw new Error('Details exceed the size limit.');
    const detail=JSON.parse(text);
    if (detail.schemaVersion !== 1 || detail.id !== record.id || detail.contentHash !== record.contentHash) throw new Error('Details do not match this opportunity.');
    return detail;
  })();
  detailCache.set(record.detailPath,request);
  if (detailCache.size > 30) detailCache.delete(detailCache.keys().next().value);
  try { return await request; } catch (error) { detailCache.delete(record.detailPath); throw error; }
}
function addAssessment(parent, id, field, label, savePrivate) {
  const choices=[['unknown','Not checked'],['appears_yes','I think I meet this'],['appears_no','I may not meet this'],['interpretation','I need help interpreting this']];
  parent.append(selectInput(label,assessmentValue(saved[id],field),choices,value=>{
    const previous=saved[id]?.assessments;
    const assessments={...(previous && typeof previous==='object' ? previous : {}),[field]:value};
    return savePrivate(id,'assessments',assessments);
  }));
}
function addPrivateSpace(parent, record, detail, unavailable) {
  const entry=saved[record.id];
  if (!entry) {
    if (!unavailable) parent.append(el('p','callout','Save this opportunity to add private notes and review requirements on this device.'));
    return;
  }
  parent.append(el('h4','','Your private notes and requirements check'));
  parent.append(el('p','','These are your own assessments, not an eligibility decision. Only the recruiting organization can decide.'));
  const feedback=el('p','callout'); feedback.hidden=true; feedback.setAttribute('role','status');
  const savePrivate=(id,field,value)=>{
    const saved=saveField(id,field,value);
    feedback.textContent=saved ? '' : listBlocked ? listIssue : 'Your latest change could not be saved. Copy any unsaved text and check browser storage.';
    feedback.hidden=saved;
    return saved;
  };
  if (detail?.requirements) addAssessment(parent,record.id,'qualifications','My check of the minimum qualifications excerpt',savePrivate);
  else if (!unavailable && detail) parent.append(el('p','callout','Qualifications were not provided in this dataset. Check the official source.'));
  if (detail?.residency) addAssessment(parent,record.id,'residency','My residency check',savePrivate);
  parent.append(selectInput('My application stage',entry.stage || 'saved', [['saved','Saved'],['applied','Applied'],['assessment','Assessment or interview'],['finished','Finished']],value=>savePrivate(record.id,'stage',value)));
  const label = el('label','','Notes (stored only in this browser)');
  const area = document.createElement('textarea'); area.maxLength=2000; area.value=typeof entry.note==='string' ? entry.note : '';
  area.addEventListener('input',()=>savePrivate(record.id,'note',area.value)); label.append(area); parent.append(label,feedback);
}
function addChangeActions(parent, record, comparison, detailAvailable) {
  if (!saved[record.id] || !detailAvailable || !['changed','untracked','uncertain','upgrade'].includes(comparison.state)) return;
  const actions=el('div','detail-actions');
  const button=el('button','secondary',comparison.state === 'untracked' ? 'Start tracking changes' : comparison.state === 'upgrade' ? 'Start full-text tracking' : 'Mark this version reviewed');
  button.type='button';
  button.addEventListener('click',()=>{
    const baseline=makeBaseline(record,findSource(record.sourceId));
    if (!baseline) { alert('This source version cannot be tracked yet.'); return; }
    if (saveField(record.id,'baseline',baseline)) render();
  });
  actions.append(button); parent.append(actions);
}
function renderDetail(parent, record, detail, unavailable, comparison) {
  parent.replaceChildren();
  if (!unavailable && detail) {
    parent.append(el('h4','','What to check before applying'));
    parent.append(el('p','callout','Use this guide to review the evidence below. Only the recruiting organization can decide whether you qualify.'));
    const guide=el('ul','requirement-guide');
    for (const item of requirementsGuide(record,detail)) {
      const row=el('li'); row.append(el('strong','',item.title),el('p','',item.message)); guide.append(row);
    }
    parent.append(guide);
    addSection(parent,'Minimum qualifications from the source',detail.requirements,detail.maybeShortened?.requirements);
    parent.append(el('p','callout','Other requirements may appear in the role description or official notice. Review the complete source before deciding whether to apply.'));
    if (detail.residency) addSection(parent,'Residency information',detail.residency,detail.maybeShortened?.residency);
    if (detail.description) addSection(parent,'About the role',detail.description,detail.maybeShortened?.description);
    if (record.salaryFrom || record.salaryTo) addSection(parent,'Salary information',[record.salaryFrom,record.salaryTo].filter(Boolean).join(' – ') + (record.salaryFrequency ? ` (${record.salaryFrequency})` : ''));
    addSection(parent,'How to apply',detail.instructions || 'Search for the reference number on the official careers portal.',detail.maybeShortened?.instructions);
    const official = el('p'); official.append(employerLink(record)); parent.append(official);
    parent.append(el('p','callout','The source may update weekly. A listing in this dataset does not guarantee that applications are still open. Some source fields are not tracked. Confirm dates, eligibility and instructions on the official portal.'));
    const eventLabels={first_seen:'First seen in the dataset',changed:'Source details changed',not_seen:'No longer seen in the dataset',returned:'Seen again in the dataset',conflicted:'Conflicting source records withheld'};
    const fieldLabels={deadline:'date',qualifications:'qualifications',residency:'residency',application:'application guidance',role:'role or organization',location:'location',employment:'working pattern',pay:'pay',description:'description'};
    if (Array.isArray(detail.observations) && detail.observations.length) {
      parent.append(el('h4','','Dataset observations'));
      const list=el('ul');
      for (const observation of detail.observations) {
        if (!eventLabels[observation.type]) continue;
        const fields=Array.isArray(observation.changedFields) ? observation.changedFields.map(name=>fieldLabels[name]).filter(Boolean) : [];
        list.append(el('li','',`${eventLabels[observation.type]}: ${displayDate(observation.observedAt)}${fields.length ? ` (${fields.join(', ')})` : ''}`));
      }
      parent.append(list);
    }
    parent.append(el('p','reference',`${sourceInfo(findSource(record.sourceId))} Source: NYC Department of Citywide Administrative Services. We select external postings, normalize fields and compare observations.`));
  } else if (!unavailable) {
    parent.append(el('p','callout','We could not load this opportunity’s details. Your notes are still available, and you can check the official source.'));
    const official=el('p'); official.append(link('Open official source',record.evidenceUrl)); parent.append(official);
  } else {
    const baseline=saved[record.id]?.baseline;
    if (baseline?.evidenceUrl) { const official=el('p'); official.append(link('Check the official source',baseline.evidenceUrl)); parent.append(official); }
  }
  addChangeActions(parent,record,comparison,Boolean(detail));
  addPrivateSpace(parent,record,detail,unavailable);
}
function card(record, unavailable = false, now = new Date()) {
  const box = el('article','opportunity');
  const top = el('div','card-top');
  const intro = el('div');
  intro.append(el('p','org-line',record.organization || 'Public-sector organization'),el('h3','',record.title || 'Saved opportunity'));
  const button = el('button','save',saved[record.id] ? 'Saved ✓' : 'Save');
  button.type='button'; button.setAttribute('aria-pressed',String(Boolean(saved[record.id])));
  button.disabled = listBlocked;
  button.setAttribute('aria-label',`${saved[record.id] ? 'Remove' : 'Save'} ${record.title || 'opportunity'}`);
  button.addEventListener('click',() => saveRecord(record));
  top.append(intro,button); box.append(top);
  let comparison={state:'unavailable',fields:[]};
  if (unavailable) {
    const entry=saved[record.id];
    const source=findSource(entry?.baseline?.sourceId || entry?.sourceId);
    const status=compareUnavailable(entry,source,record.id);
    const message=status==='conflicted' ? 'Conflicting source records mean this opportunity is withheld from the catalogue. Its status is unknown; check the official source.' : status==='not_listed' ? 'This opportunity is not in the latest accepted external-posting dataset. Its status is unknown; check the official source.' : status==='older' ? 'The available dataset is older than your saved version. Check the official source.' : 'We cannot confirm this opportunity’s current status. Check the official source.';
    box.append(el('p','callout',message));
  } else {
    const meta = el('div','meta');
    meta.append(el('span','pill',record.location || record.jurisdiction || 'Location not provided'));
    if (record.deadlineDate) {
      const days = daysUntilDate(record.deadlineDate,now);
      const past = days !== null && days < 0;
      const dateLabel = displayDate(record.deadlineDate,true);
      const label = past ? `Date passed ${dateLabel} — check source` : days === 0 ? `Source date is today, ${dateLabel} (NYC)` : days !== null && days <= 7 ? `Source date in ${days} ${days === 1 ? 'day' : 'days'}, ${dateLabel} (NYC)` : `Posted until ${dateLabel}`;
      meta.append(el('span',past || days !== null && days <= 7 ? 'pill warn' : 'pill',label));
    } else meta.append(el('span','pill warn',record.deadlineRaw ? `Date: ${record.deadlineRaw}` : 'No fixed date provided'));
    if (record.employment) meta.append(el('span','pill',record.employment));
    if (record.careerLevel) meta.append(el('span','pill',record.careerLevel));
    const pay = [record.salaryFrom, record.salaryTo].filter(Boolean).join(' – ');
    if (pay) meta.append(el('span','pill',`Pay: ${pay}${record.salaryFrequency ? ' (' + record.salaryFrequency + ')' : ''}`));
    box.append(meta);
    if (hasPreferences(preferences)) {
      const matched=rankOpportunity(record,preferences).matched;
      if (matched.length) box.append(el('p','match-reason',`Matches your preferences: ${matched.join(', ')}. This does not check eligibility.`));
    }
    if (saved[record.id]) {
      comparison=compareWithBaseline(saved[record.id],record,findSource(record.sourceId));
      const messages={changed:`Since you saved or last reviewed this: ${comparison.fields.join(', ') || 'other published details'} changed. Check the source.`,
        untracked:'Change tracking is not active for this saved opportunity yet. Open the details to start.',
        upgrade:'Earlier tracking used excerpts only. Review this version to start tracking the complete text of the collected fields; earlier changes outside excerpts are unknown.',
        partial:'This source version can track only stored excerpts. Changes outside them may be unknown; check the official source.',
        older:'This dataset is older than your saved version. Check the official source.',
        uncertain:'The available details differ, but we cannot confirm when they changed. Check the official source.',
        unavailable:'Change tracking is unavailable for this source version.'};
      if (comparison.historyIncomplete && messages[comparison.state]) messages[comparison.state] += ' Full text was not tracked for both versions, so other changes may be unknown.';
      if (messages[comparison.state]) box.append(el('p','change-banner',messages[comparison.state]));
    }
  }
  const bottom = el('div','card-bottom');
  bottom.append(el('span','reference',`Reference ${record.reference || 'not provided'} · ${unavailable ? 'Saved on this device' : 'Official dataset'}`));
  if (!unavailable) {
    if (/^\d{1,30}$/.test(record.reference || '')) bottom.append(copyReference(record.reference));
    bottom.append(employerLink(record),link('View official source',record.evidenceUrl));
  }
  box.append(bottom);
  const details = el('details','details');
  details.append(el('summary','',unavailable ? 'Your notes and status' : 'See requirements and next steps'));
  const content = el('div','detail-content'); content.setAttribute('aria-live','polite');
  details.append(content); box.append(details);
  let loaded=false;
  async function openDetails() {
    if (loaded) return;
    if (unavailable) { loaded=true; renderDetail(content,record,null,true,comparison); return; }
    content.replaceChildren(el('p','','Loading source details…'));
    try { const detail=await loadDetail(record); loaded=true; renderDetail(content,record,detail,false,comparison); }
    catch {
      renderDetail(content,record,null,false,comparison);
      const retry=el('button','secondary','Try loading details again'); retry.type='button';
      retry.addEventListener('click',openDetails); content.prepend(retry);
    }
  }
  details.addEventListener('toggle',()=>{if(details.open) openDetails();});
  return box;
}
function empty(title, message) { const div=el('div','empty'); div.append(el('h3','',title),el('p','',message)); return div; }
function updateSourceSummary() {
  const source = catalogue.sources[0];
  $('#source-summary').textContent = !catalogueAvailable ? 'Catalogue could not be loaded.' : source ? sourceInfo(source) : 'No successfully collected source yet.';
}
function render() {
  $('#saved-count').textContent = listBlocked ? '—' : String(Object.keys(saved).length);
  const now = new Date();
  const showSaved = $('#view').value === 'saved';
  const country = $('#country').value, deadline = $('#deadline').value;
  const words = search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const places = place.toLowerCase().split(/[\s,]+/).filter(Boolean);
  $('#entry').setAttribute('aria-pressed',String(entryOnly));
  $('#remote').setAttribute('aria-pressed',String(remoteOnly));
  $('#closing').setAttribute('aria-pressed',String(deadline === 'upcoming'));
  const ranking = hasPreferences(preferences);
  let records = catalogue.opportunities.filter(r => {
    if (!showSaved && daysUntilDate(r.deadlineDate,now) < 0) return false;
    if (entryOnly && !/\bentry[ -]level\b/i.test(r.careerLevel || '')) return false;
    if (remoteOnly && !/^(?:fully remote|remote|work from home)(?:$|\s*[-,(])/i.test(r.location || '')) return false;
    const geography = [r.location,r.jurisdiction,r.country,r.sourceId === 'nyc-jobs' ? 'NYC USA' : ''].join(' ').toLowerCase();
    if (!places.every(word=>geography.includes(word))) return false;
    if (showSaved && !saved[r.id]) return false;
    if (country && r.country !== country) return false;
    if (deadline === 'known' && !r.deadlineDate || deadline === 'unknown' && r.deadlineDate || deadline === 'upcoming' && !dateIsUpcoming(r.deadlineDate,now)) return false;
    const haystack = [r.title,r.organization,r.location,r.category,r.reference].join(' ').toLocaleLowerCase();
    return words.every(word=>haystack.includes(word));
  }).map(record=>({record,score:ranking ? rankOpportunity(record,preferences).score : 0}))
    .sort((a,b) => (deadline === 'upcoming' ? a.record.deadlineDate.localeCompare(b.record.deadlineDate) : 0) || b.score-a.score || (b.record.postedDate || '').localeCompare(a.record.postedDate || '') || a.record.title.localeCompare(b.record.title))
    .map(item=>item.record);
  const ids = new Set(catalogue.opportunities.map(x => x.id));
  const unavailable = showSaved && !country && !deadline && !places.length && !entryOnly && !remoteOnly && !words.length ? Object.entries(saved).filter(([id])=>!ids.has(id)).map(([id,value])=>({id,...value,unavailable:true})) : [];
  records = records.concat(unavailable);
  const count = records.length;
  $('#result-count').textContent = `${count} ${count === 1 ? 'opportunity' : 'opportunities'}${showSaved ? ' in your list' : ' in this catalogue'}`;
  const container = $('#results'); container.replaceChildren();
  if (!count) {
    if (showSaved) container.append(empty('Your list is quiet for now','Save an opportunity to keep it here, or clear your filters.'));
    else if (!catalogueAvailable) container.append(empty('We could not load the catalogue','Please try again later. Your saved list is still on this device.'));
    else if (!catalogue.sources.length) container.append(empty('Opportunities are not available yet','A verified source needs a successful collection before results can appear here.'));
    else {
      const message = remoteOnly ? 'No matching postings explicitly list a remote work location.' : 'Try a different keyword or location.';
      const notice = empty('No matches found',message);
      const portals = el('a','','Browse official portals by country');
      portals.href = '#portal-heading';
      notice.append(portals);
      container.append(notice);
    }
  } else for (const record of records.slice(0,shown)) container.append(card(record,Boolean(record.unavailable),now));
  $('#more').hidden = count <= shown;
  updateSourceSummary();
}
function resetFilters() { place=''; entryOnly=false; remoteOnly=false; $('#place').value=''; $('#search').value=''; search=''; $('#country').value=''; $('#deadline').value=''; $('#view').value='all'; shown=PAGE; render(); }
function displayPreferences() {
  $('#interests').value=preferences.interests;
  $('#preferred-location').value=preferences.location;
  $('#preferred-employment').value=preferences.employment;
  $('#preference-status').textContent=hasPreferences(preferences) ? 'Preferences are saved on this device and used to order results.' : 'No preferences saved.';
}
$('#preferences-form').addEventListener('submit',event=>{
  event.preventDefault();
  const next=normalizePreferences({interests:$('#interests').value,location:$('#preferred-location').value,employment:$('#preferred-employment').value});
  if (persist(PREFERENCES_KEY,next)) { preferences=next; shown=PAGE; displayPreferences(); render(); }
});
$('#clear-preferences').addEventListener('click',()=>{
  const next=normalizePreferences();
  if (persist(PREFERENCES_KEY,next)) { preferences=next; shown=PAGE; displayPreferences(); render(); }
});
$('#search-form').addEventListener('submit',event=>{ event.preventDefault();search=$('#search').value;place=$('#place').value;shown=PAGE;render();$('#main').scrollIntoView({behavior:'smooth'}); });
$('#entry').addEventListener('click',()=>{entryOnly=!entryOnly;shown=PAGE;render();});
$('#remote').addEventListener('click',()=>{remoteOnly=!remoteOnly;shown=PAGE;render();});
$('#closing').addEventListener('click',()=>{const date=$('#deadline');date.value=date.value==='upcoming'?'':'upcoming';shown=PAGE;render();});
for (const name of ['country','deadline','view']) $(`#${name}`).addEventListener('change',()=>{shown=PAGE;render();});
$('#reset').addEventListener('click',resetFilters);
$('#more').addEventListener('click',()=>{shown+=PAGE;render();});
$('#show-saved').addEventListener('click',()=>{resetFilters();$('#view').value='saved';render();$('#main').scrollIntoView({behavior:'smooth'});});
$('#export-list').addEventListener('click',()=>{
  const status=$('#backup-status');
  try {
    const data=createListBackup(currentStoredList());
    const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url; a.download='globalgov-private-list.json'; document.body.append(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    status.textContent='Your browser was asked to download the backup. Keep the file somewhere private.';
  } catch (error) {
    status.textContent='Could not create the backup. '+(error.message || 'Check browser storage and try again.');
  }
});
$('#import-list').addEventListener('change',async event=>{
  const input=event.currentTarget, status=$('#backup-status'), file=input.files?.[0];
  if (!file) return;
  input.disabled=true;
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new Error('Choose a backup file smaller than 5 MiB.');
    const body=await file.text();
    if (!listIsCurrent()) throw new Error(listIssue || 'Your current list could not be checked safely.');
    const current=currentStoredList();
    const result=mergeListBackup(current,body);
    if (result.added && !persist(LIST_KEY,result.saved)) throw new Error('Your browser could not save the restored list.');
    saved=result.saved; shown=PAGE; render();
    status.textContent='Restored '+result.added+' '+(result.added===1?'opportunity':'opportunities')+'. Kept '+result.skipped+' already on this device unchanged.';
  } catch (error) {
    status.textContent='Could not restore the backup. '+(error.message || 'Your list was not changed.');
  } finally { input.value=''; input.disabled=false; }
});

async function init() {
  if (listBlocked) showListIssue(listIssue);
  displayPreferences();
  try {
    const response = await fetch('./catalogue.json',{cache:'no-store'});
    if (!response.ok) throw new Error('Catalogue unavailable');
    const data = await response.json();
    if (data.schemaVersion !== 2 || !Array.isArray(data.sources) || !Array.isArray(data.opportunities)) throw new Error('Invalid catalogue');
    const ids=new Set();
    for (const record of data.opportunities) {
      if (!record || typeof record.id !== 'string' || typeof record.title !== 'string' || typeof record.sourceId !== 'string' || !/^details\/[a-f0-9]{64}\.json$/.test(record.detailPath || '') || !/^[a-f0-9]{64}$/.test(record.contentHash || '') || ids.has(record.id)) throw new Error('Invalid opportunity index.');
      ids.add(record.id);
    }
    catalogue=data; catalogueAvailable=true;
    for (const country of [...new Set(data.opportunities.map(x=>x.country).filter(x=>typeof x==='string' && x))].sort()) {
      const option=el('option','',country);option.value=country;$('#country').append(option);
    }
  } catch { catalogueAvailable=false; }
  render();
}
if (typeof window !== 'undefined') window.addEventListener('storage', event => {
  if ((event.key === LIST_KEY && event.newValue !== storedListText) || (event.key === null && storedListText !== null)) blockList(changedList);
});
init();
