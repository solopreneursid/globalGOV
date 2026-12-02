// Public starting points, reviewed against the named official pages on the date below.
// These records do not determine eligibility or claim complete local coverage.
export const REVIEWED_ON = '2026-12-02';
export const TOPICS = Object.freeze({ income: 'Income support', essentials: 'Health & essentials', work: 'Finding work' });
const INDEX_ONLY = new Set(['us-fl-ui','us-ma-ui','ca-on-work','ca-on-help','in-tn-work','fr-unemployment','mx-work','mx-cdmx-ui','ng-nelex']);

const source = (id, title, description, url, agency, topic, language = 'English', regions = null) => ({ id, title, description, url, agency, topic, language, regions, reviewedOn: REVIEWED_ON, retrieval: INDEX_ONLY.has(id) ? 'index-only' : 'opened' });
const region = (id, name, sources) => ({ id, name, sources });

export const COUNTRIES = [
  {
    id: 'us', name: 'United States', regionLabel: 'State',
    regionHint: 'Unemployment claims usually depend on where you worked, which may be different from where you live.',
    sources: [
      source('us-ui', 'Understand unemployment benefits', 'Find your state agency and learn where to ask about a claim.', 'https://www.usa.gov/unemployment-benefits/', 'USAGov', 'income'),
      source('us-health', 'Explore health coverage after job loss', 'Review health insurance options if you lost coverage through a job.', 'https://www.healthcare.gov/unemployed/coverage/', 'HealthCare.gov', 'essentials'),
    ],
    regions: [
      region('ca', 'California', [source('us-ca-ui', 'Explore California unemployment benefits', 'Review the state’s steps for applying and managing a claim.', 'https://edd.ca.gov/UNEMPLOYMENT', 'California Employment Development Department', 'income')]),
      region('fl', 'Florida', [source('us-fl-ui', 'Explore Florida reemployment assistance', 'Review the state’s information on applying for assistance.', 'https://floridajobs.org/workforce-resources/reemployment-assistance/claimants/apply-for-benefits', 'FloridaCommerce', 'income')]),
      region('il', 'Illinois', [source('us-il-ui', 'Explore Illinois unemployment insurance', 'Find the state’s benefits and claim information.', 'https://ides.illinois.gov/unemployment', 'Illinois Department of Employment Security', 'income')]),
      region('ma', 'Massachusetts', [source('us-ma-ui', 'Explore Massachusetts unemployment benefits', 'Review application information and what you may need to provide.', 'https://www.mass.gov/how-to/apply-for-unemployment-insurance-benefits', 'Massachusetts Department of Unemployment Assistance', 'income')]),
      region('nj', 'New Jersey', [
        source('us-nj-ui', 'Explore New Jersey unemployment benefits', 'Review how to apply and the information the state requests.', 'https://www.nj.gov/labor/myunemployment/before/about/howtoapply/infoneeded.shtml', 'New Jersey Department of Labor', 'income'),
        source('us-nj-help', 'Screen for other New Jersey support', 'Learn about the state’s screening tool for food, cash and health coverage.', 'https://www.nj.gov/humanservices/njsnap/resources/', 'New Jersey Department of Human Services', 'essentials'),
        source('us-nj-contact', 'Get help with an unemployment claim', 'Find official contact and in-person support information.', 'https://www.nj.gov/labor/myunemployment/help/contact-us/', 'New Jersey Department of Labor', 'income'),
      ]),
      region('ny', 'New York', [source('us-ny-ui', 'Explore New York unemployment benefits', 'Review how to apply and what to gather before you begin.', 'https://www.ny.gov/services/get-unemployment-assistance', 'New York State', 'income')]),
      region('tx', 'Texas', [source('us-tx-ui', 'Explore Texas unemployment benefits', 'Review official answers about applying for benefits.', 'https://apps.twc.texas.gov/UBS/afbfaq.do', 'Texas Workforce Commission', 'income')]),
    ],
  },
  {
    id: 'ca', name: 'Canada', regionLabel: 'Province or territory',
    regionHint: 'Federal employment insurance and provincial services have different rules.',
    sources: [
      source('ca-ei', 'Explore Employment Insurance', 'Find the federal application steps and the information to have ready.', 'https://www.canada.ca/en/services/benefits/ei/ei-regular-benefit/apply.html', 'Government of Canada', 'income'),
      source('ca-losing-job', 'Plan after losing a job', 'Read the federal guide to income, expenses and finding work.', 'https://www.canada.ca/en/financial-consumer-agency/services/losing-job.html', 'Financial Consumer Agency of Canada', 'work'),
    ],
    regions: [
      region('ab', 'Alberta', [source('ca-ab-support', 'Explore Alberta income support', 'Review provincial financial support and how to seek help.', 'https://www.alberta.ca/income-support', 'Government of Alberta', 'income')]),
      region('bc', 'British Columbia', [source('ca-bc-work', 'Explore employment services in British Columbia', 'Learn about WorkBC’s employment and training services.', 'https://news.gov.bc.ca/factsheets/improving-services-at-workbc', 'Government of British Columbia', 'work')]),
      region('on', 'Ontario', [source('ca-on-work', 'Find employment support in Ontario', 'Explore local employment and training services.', 'https://www.ontario.ca/page/employment-ontario', 'Government of Ontario', 'work'), source('ca-on-help', 'Explore Ontario social assistance', 'Learn about financial and employment support, including emergency assistance.', 'https://www.ontario.ca/page/social-assistance', 'Government of Ontario', 'income')]),
      region('qc', 'Québec', [source('ca-qc-work', 'Find help with job search in Québec', 'Explore provincial employment assistance. The official page is available in English.', 'https://www.quebec.ca/en/employment/find-job-internship/employment-assistance-programs/help-finding-job/job-search-goals', 'Government of Québec', 'work')]),
    ],
  },
  {
    id: 'in', name: 'India', regionLabel: 'State or union territory',
    regionHint: 'Some support depends on state rules or on whether you are covered by a specific scheme.',
    sources: [
      source('in-ncs', 'Explore the National Career Service', 'Find national employment and career services for jobseekers.', 'https://ncs.gov.in/about-us', 'Ministry of Labour and Employment', 'work'),
      source('in-esic', 'Check relief for eligible ESIC-insured workers', 'Read the government’s notice on the Atal Beemit Vyakti Kalyan Yojana and its conditions.', 'https://www.pib.gov.in/PressReleasePage.aspx?PRID=2289944&lang=1&reg=48', 'Press Information Bureau', 'income'),
      source('in-schemes', 'Explore government schemes', 'Find central and state schemes and their official application information.', 'https://www.myscheme.gov.in/about', 'Government of India · myScheme', 'essentials'),
    ],
    regions: [
      region('ka', 'Karnataka', [source('in-ka-work', 'Explore Karnataka employment services', 'Find the state’s job and skills portal.', 'https://yuvaudyogasethu.karnataka.gov.in/en/user-guide/job-seeker', 'Government of Karnataka', 'work')]),
      region('mh', 'Maharashtra', [source('in-mh-work', 'Explore Maharashtra skills and employment services', 'Learn about the state’s employment and training platform.', 'https://www.mahaswayam.gov.in/about', 'Government of Maharashtra', 'work')]),
      region('tn', 'Tamil Nadu', [source('in-tn-work', 'Explore Tamil Nadu employment services', 'Find the state employment and career guidance portal.', 'https://employmentexchange.tn.gov.in/', 'Government of Tamil Nadu', 'work')]),
    ],
  },
  {
    id: 'au', name: 'Australia', regionLabel: 'State or territory',
    regionHint: 'Federal payments and state or territory programs may have different conditions.',
    sources: [
      source('au-income', 'Explore support after job loss', 'Compare federal income-support options and find out how to claim.', 'https://www.servicesaustralia.gov.au/getting-payment-when-youre-recently-unemployed?context=60064', 'Services Australia', 'income'),
      source('au-other', 'Find other support while unemployed', 'Explore other support, including links for states and territories.', 'https://www.servicesaustralia.gov.au/getting-other-help-when-recently-unemployed?context=60064', 'Services Australia', 'essentials'),
    ],
    regions: [
      region('nsw', 'New South Wales', [source('au-nsw-help', 'Explore New South Wales savings and support', 'Search NSW rebates, grants and support services.', 'https://www.service.nsw.gov.au/services/savings-finder', 'Service NSW', 'essentials')]),
      region('vic', 'Victoria', [source('au-vic-work', 'Find job-search support in Victoria', 'Find information about local career and training support.', 'https://www.vic.gov.au/finding-job/', 'Government of Victoria', 'work')]),
    ],
  },
  {
    id: 'gb', name: 'United Kingdom', regionLabel: 'Nation',
    regionHint: 'Some services differ across the UK. Choose a nation to see the relevant links.',
    sources: [
      source('gb-redundancy', 'Explore support after redundancy', 'Review benefit and job-search information for Great Britain.', 'https://www.gov.uk/guidance/redundancy-help-finding-work-and-claiming-benefits', 'GOV.UK', 'income', 'English', ['england', 'scotland', 'wales']),
    ],
    regions: [
      region('england', 'England', [source('gb-england-uc', 'Get help with a Universal Credit claim', 'Find official information about help with an application.', 'https://www.gov.uk/guidance/get-help-with-your-universal-credit-claim', 'GOV.UK', 'income')]),
      region('ni', 'Northern Ireland', [source('gb-ni-support', 'Explore support while unemployed', 'Find Northern Ireland information about support for people without work.', 'https://www.nidirect.gov.uk/articles/universal-credit-if-youre-unemployed', 'nidirect', 'income')]),
      region('scotland', 'Scotland', [source('gb-scotland-work', 'Get help after redundancy in Scotland', 'Find Scottish Government guidance and employment support.', 'https://www.mygov.scot/help-redundancy', 'Scottish Government', 'work')]),
      region('wales', 'Wales', [source('gb-wales-work', 'Get work and training support in Wales', 'Explore Working Wales support after job loss.', 'https://workingwales.gov.wales/change-your-story/lost-your-job-lets-get-to-work', 'Working Wales', 'work')]),
    ],
  },
  {
    id: 'br', name: 'Brazil', regionLabel: 'State', regionHint: 'This starting point is national. State-level guidance has not yet been reviewed.',
    sources: [source('br-unemployment', 'Explore unemployment insurance', 'Read how to request temporary unemployment assistance and check the conditions.', 'https://www.gov.br/pt-br/servicos/solicitar-o-seguro-desemprego', 'Government of Brazil', 'income', 'Portuguese')],
    regions: [],
  },
  {
    id: 'fr', name: 'France', regionLabel: 'Region', regionHint: 'This starting point is national. Regional guidance has not yet been reviewed.',
    sources: [source('fr-unemployment', 'Explore unemployment support', 'Read about registering with France Travail and requesting an assessment.', 'https://www.francetravail.fr/candidat/vos-droits-et-demarches/vos-demarches-aupres-de-pole-emp/demander-ses-allocations.html', 'France Travail', 'income', 'French')],
    regions: [],
  },
  {
    id: 'de', name: 'Germany', regionLabel: 'State', regionHint: 'This starting point is federal. State-level guidance has not yet been reviewed.',
    sources: [source('de-unemployment', 'Explore the steps after job loss', 'Review the federal employment agency’s guidance on registering and applying.', 'https://www.arbeitsagentur.de/arbeitslosengeld/so-beantragen-sie-arbeitslosengeld', 'Federal Employment Agency', 'income', 'German')],
    regions: [],
  },
  {
    id: 'cn', name: 'China', regionLabel: 'Province or region', regionHint: 'This is a national portal guide. Local rules and the availability of online applications can differ.',
    sources: [source('cn-insurance', 'Explore the unemployment insurance portal guide', 'Review the government guide to online applications and local services. Check the current rules with the responsible agency.', 'https://www.12333.gov.cn/portal/common/bszn/sydysl', 'National social insurance public service platform', 'income', 'Chinese')],
    regions: [],
  },
  {
    id: 'id', name: 'Indonesia', regionLabel: 'Province', regionHint: 'This is a national starting point. Provincial guidance has not yet been reviewed.',
    sources: [source('id-jkp', 'Explore job-loss protection', 'Read about Jaminan Kehilangan Pekerjaan and the conditions for participating workers.', 'https://www.bpjsketenagakerjaan.go.id/jaminan-kehilangan-pekerjaan.html', 'BPJS Ketenagakerjaan', 'income', 'Indonesian')],
    regions: [],
  },
  {
    id: 'jp', name: 'Japan', regionLabel: 'Prefecture', regionHint: 'Employment insurance is administered through Hello Work. Local services may differ.',
    sources: [source('jp-insurance', 'Explore employment insurance', 'Read Hello Work’s answers about unemployment benefits and the application process.', 'https://www.hellowork.mhlw.go.jp/help/question05.html', 'Ministry of Health, Labour and Welfare · Hello Work', 'income', 'Japanese')],
    regions: [region('tokyo', 'Tokyo', [source('jp-tokyo-languages', 'Find Tokyo job-loss guidance in multiple languages', 'The Tokyo Labour Bureau links to multilingual guidance for people who have left work.', 'https://jsite.mhlw.go.jp/tokyo-roudoukyoku/newpage_00649.html', 'Tokyo Labour Bureau', 'work', 'Japanese with multilingual documents')])],
  },
  {
    id: 'mx', name: 'Mexico', regionLabel: 'State or federal entity', regionHint: 'National employment services and Mexico City programs have different conditions.',
    sources: [source('mx-work', 'Explore national job-search support', 'Read about the National Employment Service and its support for jobseekers.', 'https://www.gob.mx/stps/es/acciones-y-programas/servicio-nacional-de-empleo-99031', 'Secretariat of Labour and Social Welfare', 'work', 'Spanish')],
    regions: [region('cdmx', 'Mexico City', [source('mx-cdmx-ui', 'Explore Mexico City unemployment support', 'Review the city program and its current conditions.', 'https://www.trabajo.cdmx.gob.mx/programa_sociales_y_servicios/seguro-de-desempleo', 'Mexico City Secretariat of Labour', 'income', 'Spanish')])],
  },
  {
    id: 'ng', name: 'Nigeria', regionLabel: 'State', regionHint: 'This employment-service starting point is national. State-level guidance has not yet been reviewed.',
    sources: [source('ng-nelex', 'Explore the national labour exchange', 'Learn about the Ministry of Labour and Employment’s employment exchange.', 'https://labour.gov.ng/national-electronic-labour-exchange-nelex/', 'Federal Ministry of Labour and Employment', 'work')],
    regions: [],
  },
  {
    id: 'pk', name: 'Pakistan', regionLabel: 'Province or territory', regionHint: 'This is a national employment starting point. Provincial guidance has not yet been reviewed.',
    sources: [source('pk-next', 'Explore the national employment exchange', 'Find the Government of Pakistan’s employment portal.', 'https://jobs.gov.pk/', 'Government of Pakistan', 'work')],
    regions: [],
  },
  {
    id: 'za', name: 'South Africa', regionLabel: 'Province', regionHint: 'This starting point is national. Provincial guidance has not yet been reviewed.',
    sources: [source('za-uif', 'Explore unemployment insurance benefits', 'Review the Unemployment Insurance Fund’s official guidance and conditions.', 'https://www.gov.za/services/services-residents/world-work/uif/uif-unemployment-benefits', 'South African Government', 'income')],
    regions: [],
  },
];

export function findCountry(id) { return COUNTRIES.find(country => country.id === id) ?? null; }
export function findRegion(country, id) { return country?.regions.find(region => region.id === id) ?? null; }
export function makePlan(countryId, regionId = '', topics = []) {
  const country = findCountry(countryId);
  if (!country) return { country: null, region: null, national: [], regional: [] };
  const selected = findRegion(country, regionId);
  const allowed = new Set(topics.filter(topic => Object.hasOwn(TOPICS, topic)));
  const matches = item => !allowed.size || allowed.has(item.topic);
  const national = country.sources.filter(item => (!item.regions || (selected && item.regions.includes(selected.id))) && matches(item));
  const regional = (selected?.sources ?? []).filter(matches);
  return { country, region: selected, national, regional };
}
export function allSources() {
  return COUNTRIES.flatMap(country => [...country.sources, ...country.regions.flatMap(item => item.sources)]);
}
const SPECIFIC_STEPS = Object.freeze({
  'us-ui': ['Find the agency for the state where you worked, using the official directory.', 'Check that state’s current application instructions and ask the agency if your work crossed state lines.'],
  'us-health': ['Review the coverage options described for someone who lost job-based insurance.', 'Check the official page for current enrollment rules and how to get help.'],
  'us-nj-ui': ['Check whether New Jersey says to apply online or by phone in your situation.', 'Gather the employment history and other information listed by the agency before applying.'],
  'us-nj-help': ['Read about New Jersey’s screening tool for food, cash and health coverage.', 'If useful, follow the agency’s instructions to screen or apply through its own service.'],
  'us-nj-contact': ['Choose an appropriate contact or in-person support option from the official page.', 'Ask the agency for help with the particular application or claim.'],
  'ca-ei': ['Read the federal Employment Insurance application guide and check the information to prepare.', 'Follow the official application instructions or contact Service Canada for help.'],
  'ca-on-work': ['Explore Employment Ontario’s job-search and training services.', 'Use the official page to find a service or ask for help.'],
  'in-ncs': ['Explore the national career and job-search services described by the government.', 'Use the official portal’s instructions if you choose to register.'],
  'in-esic': ['Check the official notice for the scheme period and conditions for insured workers.', 'Contact ESIC or consult its official services to ask about your own circumstances.'],
  'au-income': ['Review the different federal payments listed for people who have stopped working.', 'Check the relevant payment’s current conditions and claim instructions on the official site.'],
  'gb-redundancy': ['Review the government’s guidance on benefit and employment options after redundancy.', 'Check the current conditions and use the official application or support route that applies.'],
  'gb-ni-support': ['Read Northern Ireland’s official guide to support while unemployed.', 'Check the relevant program’s conditions and follow the agency’s current instructions.'],
  'br-unemployment': ['Read the government’s guidance on the unemployment insurance service.', 'Check the conditions and available application channels on the official page.'],
  'de-unemployment': ['Review the employment agency’s separate steps for registering and applying.', 'Use the agency’s current instructions to determine what to do in your situation.'],
});
export function stepsForSource(item) {
  if (!item || !allSources().some(source => source.id === item.id)) return [];
  return SPECIFIC_STEPS[item.id] ?? ['Check whether the official information applies to your situation.', 'Follow the agency’s current instructions or contact it for help.'];
}
export function reviewStatus(date, now = new Date()) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'unknown';
  const timestamp = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date || !Number.isFinite(now.getTime())) return 'unknown';
  const age = Math.floor((now.getTime() - timestamp) / 86400000);
  if (age < 0) return 'unknown';
  return age > 60 ? 'review-due' : 'reviewed';
}
