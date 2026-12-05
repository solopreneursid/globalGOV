// Manually reviewed vacancy notices. Date-only notices stop displaying at the
// start of the deadline in the employer's time zone when no hour is stated.
const listings = [
  {
    country: 'Australia', title: 'Operations Officer – Conservation',
    employer: 'Department of Biodiversity, Conservation and Attractions', location: 'Walpole, Western Australia',
    deadline: '18 Dec 2026', hideAt: '2026-12-18T12:00:00+08:00',
    url: 'https://search.jobs.wa.gov.au/jobs/operations-officer-conservation-south-west-region-western-australia-australia'
  },
  {
    country: 'Canada', title: 'Criminal Court Victim Specialist',
    employer: 'Ministry of the Attorney General', location: 'Windsor, Ontario',
    deadline: '15 Dec 2026', hideAt: '2026-12-15T23:59:00-05:00',
    url: 'https://www.gojobs.gov.on.ca/Preview.aspx?JobID=248687&Language=English'
  },
  {
    country: 'France', title: 'Chargé/chargée de qualité',
    employer: 'Agence nationale des titres sécurisés', location: 'France',
    deadline: '31 Dec 2026', hideAt: '2026-12-31T00:00:00+01:00',
    url: 'https://choisirleservicepublic.gouv.fr/offre-emploi/MINT_BA008ACB-128999/'
  },
  {
    country: 'India', title: 'Scientist-D (Non-Medical)',
    employer: 'Indian Council of Medical Research', location: 'Kolkata',
    deadline: '31 Dec 2026', hideAt: '2026-12-31T17:30:00+05:30',
    url: 'https://www.icmr.gov.in/icmrobject/uploads/Recruitment/1795166694_finaladvertisement_sci_d.pdf'
  },
  {
    country: 'New Zealand', title: 'National Registry Officer',
    employer: 'Ministry of Justice', location: 'Wellington',
    deadline: '18 Dec 2026', hideAt: '2026-12-18T00:00:00+13:00',
    url: 'https://jobs.govt.nz/jobs/MOJ-1960133'
  },
  {
    country: 'United Kingdom', title: 'Class Teacher Year 1 and Year 2',
    employer: 'Pangbourne Primary School', location: 'Reading',
    deadline: '9 Dec 2026', hideAt: '2026-12-09T12:00:00Z',
    url: 'https://teaching-vacancies.service.gov.uk/jobs/class-teacher-year-1-and-year-2'
  },
  {
    country: 'United States', title: 'General Engineer',
    employer: 'National Nuclear Security Administration', location: 'Schenectady, NY or Pittsburgh, PA',
    deadline: '31 Dec 2026', hideAt: '2026-12-31T23:59:00-05:00',
    url: 'https://www.usajobs.gov/job/894391700'
  }
];

export function visibleListings(country, now = Date.now()) {
  return listings.filter(job => (!country || job.country === country) && now < Date.parse(job.hideAt))
    .sort((a, b) => Date.parse(a.hideAt) - Date.parse(b.hideAt));
}

function start() {
  const country = document.querySelector('#country');
  const list = document.querySelector('#job-list');
  for (const name of new Set(listings.map(job => job.country))) country.add(new Option(name, name));
  country.hidden = document.querySelector('#country-label').hidden = false;

  function render() {
    const jobs = visibleListings(country.value);
    const rows = jobs.map(job => {
      const row = document.createElement('li');
      const title = document.createElement('a');
      title.href = job.url;
      title.textContent = job.title;
      const employer = document.createElement('p');
      employer.textContent = job.employer;
      const location = document.createElement('p');
      location.textContent = [job.location, job.country].filter((name, index, names) => names.indexOf(name) === index).join(' · ');
      const deadline = document.createElement('small');
      deadline.textContent = 'Closes ' + job.deadline;
      row.append(title, employer, location, deadline);
      return row;
    });
    list.replaceChildren(...rows);
    document.querySelector('#result-count').textContent = jobs.length
      ? jobs.length + (jobs.length === 1 ? ' job' : ' jobs')
      : 'No current listings' + (country.value ? ' for ' + country.value : '') + '.';
  }
  country.addEventListener('change', render);
  document.addEventListener('visibilitychange', render);
  setInterval(render, 60_000);
  render();
}

if (typeof document !== 'undefined') start();
