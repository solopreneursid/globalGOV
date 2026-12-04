import { STORAGE_KEY, MAX_IMPORT_BYTES, encodePilotData, mergePilotData, parsePilotData, summarizePilot, minuteSuccess, validateRecord } from './pilot-data.mjs';

const $ = id => document.getElementById(id);
const form=$('pilot-form'), storageStatus=$('storage-status'), formStatus=$('form-status'), fileStatus=$('file-status');
const list=$('session-list'), saveButton=$('save-session'), cancelButton=$('cancel-edit'), exportButton=$('export-pilot'), importInput=$('import-pilot');
const sequences={ 'ga-ob':'A globalGOV → B NYC', 'gb-oa':'B globalGOV → A NYC', 'oa-gb':'A NYC → B globalGOV', 'ob-ga':'B NYC → A globalGOV' };
let sessions=[], storedText=null, editingId=null, storageBlocked=false;

function message(element,text,isError=false) {
  element.textContent=text;
  element.classList.toggle('error',isError);
}

function blockStorage(reason) {
  storageBlocked=true;
  for (const element of form.elements) element.disabled=true;
  exportButton.disabled=true; importInput.disabled=true;
  message(storageStatus,reason,true);
  render();
}

function readInitial() {
  try {
    storedText=localStorage.getItem(STORAGE_KEY);
    sessions=storedText===null ? [] : parsePilotData(storedText);
    message(storageStatus,'Ready. Notes are saved in this browser. Download a copy if you need to keep or move them.');
  } catch {
    blockStorage('Local notes could not be read safely. No existing data was changed. Check browser storage before continuing.');
  }
}

function persist(next) {
  if (storageBlocked) throw new Error('Local storage is unavailable. No changes were saved.');
  try {
    if (localStorage.getItem(STORAGE_KEY)!==storedText) {
      blockStorage('Notes changed in another tab. Reload this page before making more changes.');
      throw new Error('Notes changed in another tab. Reload this page before making more changes.');
    }
    const encoded=encodePilotData(next);
    localStorage.setItem(STORAGE_KEY,encoded);
    storedText=encoded;
    sessions=next;
  } catch (error) {
    if (storageBlocked) throw error;
    throw new Error('The browser could not save the notes. No new result was recorded.');
  }
}

function outcome(prefix) {
  const raw=$(`${prefix}-seconds`).value;
  return {completed:$(`${prefix}-completed`).value,route:$(`${prefix}-route`).value,evidence:$(`${prefix}-evidence`).value,help:$(`${prefix}-help`).value,seconds:raw==='' ? null : Number(raw)};
}

function setOutcome(prefix,value) {
  for (const key of ['completed','route','evidence','help']) $(`${prefix}-${key}`).value=value[key];
  $(`${prefix}-seconds`).value=value.seconds ?? '';
}

let clockStart=null;
function clearClock() {
  clockStart=null;
  $('task-clock').textContent='Start timer';
  $('clock-status').textContent='';
}
$('task-clock').addEventListener('click',()=>{
  if (clockStart===null) {
    clockStart=performance.now();
    $('task-clock').textContent='Stop timer';
    $('clock-status').textContent='Timing the entry-level task.';
  } else {
    const seconds=Math.max(1,Math.ceil((performance.now()-clockStart)/1000));
    clearClock();
    $('minute-seconds').value=seconds;
    $('clock-status').textContent='Stopped after '+seconds+' seconds.';
  }
});
function readMinute() {
  const m={source:$('minute-source').value.trim() || null,employer:$('minute-employer').value.trim() || null,
    seconds:$('minute-seconds').value ? Number($('minute-seconds').value) : null,
    help:$('minute-help').value || 'unknown',requirement:$('minute-requirement').value || 'unknown'};
  return m.source || m.employer || m.seconds!==null || m.help!=='unknown' || m.requirement!=='unknown' ? {minute:m} : {};
}
function resetForm() {
  clearClock(); form.reset(); editingId=null; saveButton.textContent='Save session'; cancelButton.hidden=true;
}

function editRecord(id) {
  const record=sessions.find(item=>item.id===id);
  if (!record || storageBlocked) return;
  clearClock();
  for (const key of ['source','employer','seconds','help','requirement']) $('minute-'+key).value=record.minute?.[key] ?? (['help','requirement'].includes(key) ? 'unknown' : '');
  editingId=id; $('participant-id').value=record.id; $('sequence').value=record.sequence; $('device').value=record.device;
  $('task-a').value=record.tasks.a || ''; $('task-b').value=record.tasks.b || ''; $('checked-on').value=record.tasks.checkedOn || ''; $('session-on').value=record.tasks.sessionOn || '';
  setOutcome('g',record.globalgov); setOutcome('o',record.official);
  $('issue').value=record.issue; $('note').value=record.note; $('consent').checked=record.consent;
  saveButton.textContent='Update session'; cancelButton.hidden=false;
  message(formStatus,`Editing ${record.id}.`); $('participant-id').focus();
}

function addText(parent,tag,text,className) {
  const node=document.createElement(tag); node.textContent=text;
  if (className) node.className=className;
  parent.append(node); return node;
}

function render() {
  if (storageBlocked) {
    for (const id of ['metric-recorded','metric-both','metric-qualified','metric-issues']) $(id).textContent='—';
    $('minute-summary').textContent='';
    $('review-note').textContent='Notes cannot be interpreted until local storage is available.';
    $('timing-summary').textContent='Comparable times are unavailable until local storage is available.';
    list.replaceChildren(); addText(list,'p','Session notes are currently unavailable.','muted'); return;
  }
  const summary=summarizePilot(sessions);
  $('metric-recorded').textContent=summary.recorded;
  $('metric-both').textContent=summary.completedBoth;
  $('metric-qualified').textContent=summary.decisionEligible;
  $('metric-issues').textContent=summary.concerns;
  const attempted=sessions.filter(s=>s.minute);
  $('minute-summary').textContent=attempted.length ? attempted.filter(s=>minuteSuccess(s.minute)).length+' of '+attempted.length+' recorded entry-level tasks reached the matching vacancy and checked a requirement within 60 seconds without help.' : 'No entry-level tasks recorded yet.';
  const warnings=[];
  if(summary.issuesUnchecked) warnings.push(`${summary.issuesUnchecked} session(s) have not been checked for serious issues.`);
  if(summary.taskContextMissing) warnings.push(`${summary.taskContextMissing} session(s) lack one or both job references, the date checked or the session date.`);
  if(summary.taskDateMismatch) warnings.push(`${summary.taskDateMismatch} session(s) have different check and session dates.`);
  $('review-note').textContent=warnings.length ? `${warnings.join(' ')} Review these gaps before interpreting results.` : 'Record both successes and problems. Unknown answers are not counted as successes.';
  $('timing-summary').textContent=summary.timedPairs ? `Of ${summary.timedPairs} paired session(s) with examples reported checked on the session date, where both tasks were correct, unassisted and timed: globalGOV was faster ${summary.globalgovFaster}, NYC was faster ${summary.officialFaster}, tied ${summary.tied}. Scenarios differ; this small pilot cannot prove superiority.` : 'No comparable timed pairs yet. Record both examples, the session date and a matching check date; both tasks must be correct, completed without help and timed.';
  list.replaceChildren();
  if (!sessions.length) { addText(list,'p','No sessions recorded yet.','muted'); return; }
  for (const record of [...sessions].sort((a,b)=>a.id.localeCompare(b.id))) {
    const card=document.createElement('article'); card.className='session-card';
    const details=document.createElement('div');
    addText(details,'strong',record.id);
    addText(details,'p',`${sequences[record.sequence]} · ${record.device==='unknown'?'Device not recorded':record.device}`);
    addText(details,'p',`Completed: globalGOV ${record.globalgov.completed}; NYC ${record.official.completed}. Serious issue: ${record.issue}.`);
    addText(details,'p',`Task A: ${record.tasks.a || 'not recorded'}; task B: ${record.tasks.b || 'not recorded'}; examples checked: ${record.tasks.checkedOn || 'not recorded'}; session: ${record.tasks.sessionOn || 'not recorded'}.`);
    if (record.note) addText(details,'p',record.note,'session-note');
    if (record.minute) addText(details,'p','Entry-level task: '+(record.minute.seconds ?? 'Unrecorded')+' seconds. Job reference match: '+(record.minute.source && record.minute.employer ? (record.minute.source===record.minute.employer ? 'yes' : 'no') : 'unknown')+'.');
    const actions=document.createElement('div'); actions.className='session-buttons';
    for (const [label,handler] of [['Edit',()=>editRecord(record.id)],['Delete',()=>{
      if (!confirm(`Delete the notes for ${record.id}?`)) return;
      try { persist(sessions.filter(item=>item.id!==record.id)); if(editingId===record.id)resetForm(); render(); message(formStatus,`${record.id} deleted.`); }
      catch(error) { message(formStatus,error.message,true); }
    }]]) {
      const button=addText(actions,'button',label,'secondary'); button.type='button'; button.disabled=storageBlocked;
      button.setAttribute('aria-label',`${label} ${record.id}`); button.addEventListener('click',handler);
    }
    card.append(details,actions); list.append(card);
  }
}

form.addEventListener('submit',event=>{
  event.preventDefault();
  try {
    if (clockStart!==null) throw new Error('Stop the task timer before saving.');
    const record=validateRecord({...readMinute(),id:$('participant-id').value.trim().toUpperCase(),sequence:$('sequence').value,device:$('device').value,
      globalgov:outcome('g'),official:outcome('o'),issue:$('issue').value,note:$('note').value.trim(),consent:$('consent').checked,
      tasks:{a:$('task-a').value.trim() || null,b:$('task-b').value.trim() || null,checkedOn:$('checked-on').value || null,sessionOn:$('session-on').value || null}});
    if (sessions.some(item=>item.id===record.id && item.id!==editingId)) throw new Error('That code already exists. Choose another code or edit the saved session.');
    const next=editingId ? sessions.map(item=>item.id===editingId ? record : item) : [...sessions,record];
    persist(next); resetForm(); render(); message(formStatus,`${record.id} saved on this device. Download coded notes to back up this session.`);
  } catch(error) { message(formStatus,error.message,true); }
});

cancelButton.addEventListener('click',()=>{resetForm();message(formStatus,'Editing cancelled.');});

exportButton.addEventListener('click',()=>{
  try {
    const data=encodePilotData(sessions), url=URL.createObjectURL(new Blob([data],{type:'application/json'}));
    const link=document.createElement('a'); link.href=url; link.download='globalgov-nyc-pilot-notes.json'; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    message(fileStatus,'Downloaded coded notes. Keep the file private; it is not encrypted.');
  } catch { message(fileStatus,'The notes could not be downloaded.',true); }
});

importInput.addEventListener('change',async()=>{
  const file=importInput.files?.[0];
  if (!file) return;
  try {
    if (file.size>MAX_IMPORT_BYTES) throw new Error('The notes file is too large.');
    const incoming=parsePilotData(await file.text()), result=mergePilotData(sessions,incoming);
    persist(result.sessions); render();
    message(fileStatus,`Restored ${result.added} session(s); ${result.skipped} existing code(s) were kept unchanged.`);
  } catch(error) { message(fileStatus,error.message,true); }
  finally { importInput.value=''; }
});

window.addEventListener('storage',event=>{
  if ((event.key===STORAGE_KEY && event.newValue!==storedText) || (event.key===null && storedText!==null)) {
    blockStorage('Notes changed in another tab. Reload this page before making more changes.');
  }
});

readInitial(); render();

let trialStarted=null, trialSeconds=null;
$('try-clock').addEventListener('click',()=>{
  if (trialStarted===null) {
    trialStarted=performance.now();
    trialSeconds=null;
    $('try-clock').textContent='Stop timer';
    $('try-status').textContent='Timer started. Open job search in a new tab.';
    return;
  }
  trialSeconds=Math.max(1,Math.ceil((performance.now()-trialStarted)/1000));
  trialStarted=null;
  $('try-clock').textContent='Restart timer';
  $('try-status').textContent='Elapsed time: '+trialSeconds+' seconds.';
});
$('try-download').addEventListener('click',()=>{
  const status=$('try-status');
  if (trialSeconds===null) {status.textContent='Start and stop the timer before downloading.';return;}
  const source=$('try-source').value.trim(), employer=$('try-employer').value.trim();
  if (![source,employer].every(value=>/^\d{0,30}$/.test(value))) {
    status.textContent='Use only digits for job references, or leave them empty.';
    return;
  }
  const result=[
    'globalGOV entry-level search · voluntary self-report',
    'Elapsed seconds: '+trialSeconds,
    'globalGOV reference: '+(source || 'Unknown'),
    'NYC Jobs reference: '+(employer || 'Unknown'),
    'References match: '+(source && employer ? (source===employer ? 'Yes' : 'No') : 'Unknown'),
    'Checked a requirement: '+$('try-requirement').value,
    'Needed help: '+$('try-help').value,
    'Stopping point: '+$('try-step').value
  ];
  try {
    const url=URL.createObjectURL(new Blob([result.join('\n')+'\n'],{type:'text/plain'}));
    const link=document.createElement('a');link.href=url;link.download='globalgov-job-search-result.txt';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent='Download requested. You decide whether to share the file.';
  } catch {status.textContent='Download failed. You can record your time and answers manually.';}
});
