import { COUNTRIES, TOPICS, makePlan, findCountry, reviewStatus, stepsForSource } from './life-data.mjs';
import { STORAGE_KEY, emptyState, parseState, encodeState } from './life-state.mjs';

const $ = id => document.getElementById(id);
const countrySelect = $('country'), regionSelect = $('region'), form = $('guide-form');
const storageStatus = $('storage-status'), clearButton = $('clear-guide');
const results = $('plan-results'), progress = $('progress'), summary = $('plan-summary'), scope = $('scope-note');
let state = emptyState(), storedRaw = null, storageAvailable = true, storageConflict = false;

function status(text, error = false) {
  storageStatus.textContent = text;
  storageStatus.classList.toggle('error', error);
}
function enableSessionOnly(message) {
  storageAvailable = false;
  status(message, true);
}
function load() {
  try {
    storedRaw = localStorage.getItem(STORAGE_KEY);
    state = parseState(storedRaw);
    status('Choices are saved in this browser. Clearing browser data can remove them.');
  } catch {
    state = emptyState();
    enableSessionOnly('Saved choices could not be read safely. Nothing was changed; this guide works for this session only.');
  }
}
function save() {
  if (!storageAvailable || storageConflict) return;
  try {
    if (localStorage.getItem(STORAGE_KEY) !== storedRaw) {
      storageConflict = true;
      status('This guide changed in another tab. Reload before saving more changes.', true);
      return;
    }
    const raw = encodeState(state);
    localStorage.setItem(STORAGE_KEY, raw);
    storedRaw = raw;
    status('Choices are saved in this browser. Clearing browser data can remove them.');
  } catch {
    enableSessionOnly('Your changes could not be saved. They remain visible only in this session.');
  }
}
function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function option(value, label) {
  const node = document.createElement('option'); node.value = value; node.textContent = label; return node;
}
function initCountries() {
  for (const country of [...COUNTRIES].sort((a,b) => a.name.localeCompare(b.name))) {
    countrySelect.append(option(country.id, country.name));
    const button = el('button', country.name);
    button.type = 'button';
    button.addEventListener('click', () => {
      countrySelect.value = country.id;
      selectCountry();
      $('plan-title').focus();
    });
    $('country-buttons').append(button);
  }
  countrySelect.value = state.country;
}
function renderRegions() {
  const country = findCountry(state.country);
  regionSelect.replaceChildren();
  if (!country) {
    regionSelect.append(option('', 'Choose a country first')); regionSelect.disabled = true;
    $('region-label').firstChild.textContent = 'State, province or region ';
    $('region-hint').textContent = 'Local guidance is available only for selected places.';
    return;
  }
  regionSelect.disabled = false;
  $('region-label').firstChild.textContent = `${country.regionLabel} `;
  regionSelect.append(option('', country.regions.length ? `Choose ${country.regionLabel.toLowerCase()} (optional)` : 'National starting points only'));
  for (const region of country.regions) regionSelect.append(option(region.id, region.name));
  regionSelect.append(option('other', 'My location is not listed'));
  regionSelect.value = state.region;
  $('region-hint').textContent = country.regionHint;
}
function nodeForItem(item, local) {
  const article = el('article', '', 'action-card');
  const top = el('div', '', 'action-top'), heading = el('div', '', 'action-heading');
  const icon = el('span', item.topic === 'income' ? '◉' : item.topic === 'work' ? '✳' : '+', 'action-icon'); icon.setAttribute('aria-hidden', 'true');
  heading.append(icon, el('h5', item.title)); top.append(heading); article.append(top, el('p', item.description));
  const meta = el('div', '', 'action-meta');
  meta.append(el('strong', local ? 'REGIONAL' : 'NATIONAL'), el('span', item.agency), el('span', `Official page: ${item.language}`));
  const review = reviewStatus(item.reviewedOn);
  meta.append(el('span', review === 'review-due' ? `Review due · source information checked ${item.reviewedOn}` : review === 'unknown' ? 'Review date unavailable' : `Source information checked ${item.reviewedOn}`));
  if (item.retrieval === 'index-only') meta.append(el('span', 'Page access not verified', 'source-unverified'));
  article.append(meta);
  const details = el('details', '', 'action-steps');
  details.append(el('summary', 'Suggested steps'));
  const list = el('ol', '', 'step-list');
  for (const [index, step] of stepsForSource(item).entries()) {
    const li = document.createElement('li'), label = el('label', '', 'step-check'), check = document.createElement('input');
    const stepId = `${item.id}:${index}`;
    check.type = 'checkbox'; check.value = stepId; check.checked = state.checked.includes(stepId); check.dataset.stepId = stepId;
    label.append(check, document.createTextNode(step)); li.append(label); list.append(li);
  }
  details.append(list); article.append(details);
  const bottom = el('div', '', 'action-bottom');
  const link = el('a', 'Open official page', 'source-link');
  link.href = item.url; link.target = '_blank'; link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', `Open official page for ${item.title} (opens in a new tab; ${item.language})`);
  bottom.append(link); article.append(bottom);
  return article;
}
function appendGroup(title, items, local) {
  if (!items.length) return;
  const group = el('section', '', 'group'), head = el('div', '', 'group-heading');
  head.append(el('h4', title), el('span', `${items.length} ${items.length === 1 ? 'link' : 'links'}`)); group.append(head);
  for (const item of items) group.append(nodeForItem(item, local));
  results.append(group);
}
function updateProgress() {
  const boxes = [...results.querySelectorAll('input[data-step-id]')];
  progress.hidden = boxes.length === 0;
  if (boxes.length) progress.textContent = `${boxes.filter(box => box.checked).length} of ${boxes.length} steps checked`;
}
function renderPlan() {
  const plan = makePlan(state.country, state.region, state.topics);
  results.replaceChildren();
  $('picker').hidden = Boolean(plan.country);
  $('selected-guide').hidden = !plan.country;
  $('clear-guide').hidden = !plan.country;
  $('regional-filter').hidden = !plan.country?.regions.length;
  if (!plan.country) {
    $('plan-title').textContent = 'Your guide will appear here.';
    summary.textContent = 'Choose a country to see a short list of official services and information.';
    scope.hidden = true;
    const empty = el('div', '', 'empty-state'), icon = el('div', '✳', 'empty-icon'); icon.setAttribute('aria-hidden', 'true');
    empty.append(icon, el('h4', 'A good place to begin'), el('p', 'Choose your country, then add a state or province if it’s available. We’ll show what we’ve reviewed so far.')); results.append(empty);
    updateProgress(); return;
  }
  $('plan-title').textContent = plan.region ? `${plan.region.name}, ${plan.country.name}` : plan.country.name;
  const count = plan.national.length + plan.regional.length;
  summary.textContent = count ? `${count} official ${count === 1 ? 'starting point' : 'starting points'} ${state.topics.length ? 'for the topics you selected' : 'for this location'}.` : 'No reviewed links match this selection yet.';
  const notes = [];
  if (state.region === 'other') notes.push('Local guidance for this location has not been reviewed. Any links below are national starting points.');
  else if (!plan.region && plan.country.regions.length) notes.push(`Choose a ${plan.country.regionLabel.toLowerCase()} to see the local links we have reviewed. Other locations remain uncovered.`);
  else if (!plan.region && !plan.country.regions.length) notes.push('Only national starting points are available here. State or regional guidance has not been reviewed.');
  if (state.country === 'gb' && !plan.region) notes.push('UK services can differ by nation, so select one of the listed nations to see the applicable links.');
  if (state.country === 'us') notes.push('For unemployment insurance, the relevant state is often where you worked. Check with the agency if you worked in another state.');
  scope.hidden = !notes.length; scope.textContent = notes.join(' ');
  if (plan.region) appendGroup(`${plan.region.name} starting points`, plan.regional, true);
  appendGroup('National starting points', plan.national, false);
  if (!count) {
    const empty = el('div', '', 'empty-state');
    empty.append(el('h4', 'More guidance is still needed'), el('p', 'Try another topic or choose a supported region. We do not infer services we have not reviewed.')); results.append(empty);
  }
  updateProgress();
}
function renderTopics() {
  for (const input of form.querySelectorAll('input[name="topic"]')) input.checked = state.topics.includes(input.value);
}
load(); initCountries(); renderRegions(); renderTopics(); renderPlan();
form.addEventListener('submit', event => event.preventDefault());
function selectCountry() {
  state.country = countrySelect.value;
  state.region = '';
  renderRegions(); save(); renderPlan();
}
countrySelect.addEventListener('change', selectCountry);
regionSelect.addEventListener('change', () => { state.region = regionSelect.value; save(); renderPlan(); });
form.addEventListener('change', event => {
  if (event.target.name !== 'topic' || !Object.hasOwn(TOPICS, event.target.value)) return;
  state.topics = [...form.querySelectorAll('input[name="topic"]')].filter(input => input.checked).map(input => input.value);
  save(); renderPlan();
});
results.addEventListener('change', event => {
  const target = event.target;
  if (!target.matches('input[data-step-id]')) return;
  const checked = new Set(state.checked); if (target.checked) checked.add(target.dataset.stepId); else checked.delete(target.dataset.stepId);
  state.checked = [...checked]; save(); updateProgress();
});
clearButton.addEventListener('click', () => {
  if (storageAvailable && !storageConflict) {
    try {
      if (localStorage.getItem(STORAGE_KEY) !== storedRaw) { storageConflict = true; status('This guide changed in another tab. Reload before clearing it.', true); return; }
      localStorage.removeItem(STORAGE_KEY); storedRaw = null;
    } catch { enableSessionOnly('Saved choices could not be cleared. Your previous data was not intentionally changed.'); return; }
  } else if (storageConflict) { status('This guide changed in another tab. Reload before clearing it.', true); return; }
  state = emptyState(); countrySelect.value = ''; renderRegions(); renderTopics(); renderPlan();
  status(storageAvailable ? 'Your saved guide choices were cleared from this browser.' : 'Choices were cleared for this session. Saved browser data remains unavailable.', !storageAvailable);
});
window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY && event.newValue !== storedRaw) { storageConflict = true; status('This guide changed in another tab. Reload before saving more changes.', true); }
});
