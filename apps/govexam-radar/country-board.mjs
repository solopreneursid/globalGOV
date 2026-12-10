import {selectRegional} from './board-regional.mjs';
import {serveOfficialNotices} from './official-feed.mjs';

// Portals remain useful when an authority has no publishable vacancies.
const portals = new Map([
  ['Australia', ['Australian Public Service Jobs', 'https://www.apsjobs.gov.au/']],
  ['Canada', ['Government of Canada Jobs', 'https://www.canada.ca/en/services/jobs/opportunities/government.html']],
  ['France', ['Choisir le service public', 'https://choisirleservicepublic.gouv.fr/']],
  ['Germany', ['Karriere.NRW public vacancies', 'https://karriere.nrw/']],
  ['India', ['ISRO careers', 'https://www.isro.gov.in/Careers.html']],
  ['New Zealand', ['New Zealand Government Jobs', 'https://jobs.govt.nz/']],
  ['United Kingdom', ['Teaching Vacancies in England', 'https://teaching-vacancies.service.gov.uk/jobs']],
  ['United States', ['USAJOBS federal vacancies', 'https://www.usajobs.gov/']]
]);
const hosts = new Map([
  ['uk-dfe-teaching-vacancies', ['teaching-vacancies.service.gov.uk', /^\/jobs\/[^/]+$/]],
  ['india-isro-opportunities', ['www.isro.gov.in', /^\/[A-Za-z0-9_/-]+\.html$/i]],
  ['india-ssb-recruitment', ['recruitment.ssb.gov.in', /^\/adv_newsUrl$/]],
  ['us-nyc-dcas-open-jobs', ['data.cityofnewyork.us', /^\/resource\/kpav-sd4t\.json$/]]
]);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pageSize = 20;
const css = 'body{margin:auto;max-width:55rem;padding:1rem;color:#182b32;background:#fcfcfa;font:1rem/1.55 system-ui}header{border-bottom:2px solid #19715a}form{display:flex;flex-wrap:wrap;gap:.75rem;align-items:end;margin:1.3rem 0}label{display:grid}input,select,button{box-sizing:border-box;max-width:100%;font:inherit;padding:.5rem}button{background:#145942;color:white;border:0;border-radius:.3rem}a{color:#125945}li{margin:.6rem 0}article{border-top:1px solid #cbd7d1;padding:.8rem 0}article h3,article p{margin:.2rem 0}nav a{padding:.6rem}summary{cursor:pointer}footer{margin-top:2rem}';

function safeNotice(row, approved, now) {
  const rule = hosts.get(row.sourceId);
  if (!Number.isSafeInteger(row.lastSeenAt) || !rule || !approved.has(row.sourceId) || !(Date.parse(row.closingAt) > now)) return false;
  try {
    const u = new URL(row.sourceUrl);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && u.hostname === rule[0] && rule[1].test(u.pathname);
  } catch { return false; }
}

export async function countryBoard(request, db, publication, read = serveOfficialNotices, regional = null) {
  const url = new URL(request.url);
  const country = (url.searchParams.get('country') || '').trim();
  const region = (url.searchParams.get('region') || '').trim().slice(0,90);
  const q = (url.searchParams.get('q') || '').trim().slice(0,60);
  const page = Number(url.searchParams.get('page') || 1);
  if ((country && !portals.has(country)) || !Number.isSafeInteger(page) || page < 1 || page > 1000) {
    return new Response('Invalid country or page.', {status:400});
  }
  const filters = new URLSearchParams({country,region,q,page:String(page),limit:String(pageSize)});
  const packets=regional?await regional(country).catch(()=>null):null;
  const now=Date.now();
  const additional=selectRegional(packets,{country,region,q},now);
  const excludeTeaching=additional.sources.some(s=>s.id==='uk');
  const offset=(page-1)*pageSize;
  const rows=additional.notices.slice(offset,offset+pageSize);
  const dbOffset=Math.max(0,offset-additional.notices.length);
  const dbPage=Math.floor(dbOffset/pageSize)+1;
  async function readPage(n) {
    filters.set('page',String(n));
    const response=await read(db,filters,'approved_staging',publication,{latestUkPage:true,excludeTeaching}).catch(()=>new Response(null,{status:503}));
    return {ok:response.ok,...(response.ok?await response.json():{sources:[],notices:[],total:0})};
  }
  const data=await readPage(dbPage);
  const sources=data.sources.filter(s=>hosts.has(s.id)&&s.commercialReuseApprovedForCurrentFields&&(!country||s.country===country)&&!(excludeTeaching&&s.id==='uk-dfe-teaching-vacancies'));
  const approved=new Set(sources.map(s=>s.id));
  const needed=pageSize-rows.length;
  const dbRows=data.notices.slice(dbOffset%pageSize);
  if(dbRows.length<needed && dbPage*pageSize<data.total) dbRows.push(...(await readPage(dbPage+1)).notices);
  rows.push(...dbRows.slice(0,needed).filter(r=>(!country||r.country===country)&&safeNotice(r,approved,now)));
  sources.push(...additional.sources);
  const total=additional.notices.length+data.total;
  const links = [...portals].filter(([name]) => !country || name === country).map(([name,[label,href]]) => '<li>'+esc(name)+' · <a href="'+esc(href)+'">'+esc(label)+'</a></li>').join('');
  const options = [...portals.keys()].map(name => '<option'+(name === country?' selected':'')+'>'+esc(name)+'</option>').join('');
  const pageLink = (n,label) => {
    const params = new URLSearchParams();
    for (const [key,value] of Object.entries({country,region,q,page:n})) if(value) params.set(key,value);
    return '<a href="?'+esc(params)+'">'+label+'</a>';
  };
  const jobs = rows.map(r => '<article data-expires="'+esc(Date.parse(r.closingAt))+'"><h3><a href="'+esc(r.sourceUrl)+'">'+esc(r.title)+'</a></h3><p>'+esc(r.employer)+' · '+esc([...new Set([r.location,r.region,r.country].filter(Boolean))].join(', '))+'</p><p>Closes '+esc(r.closingDate||r.closingAt.slice(0,10))+' · '+esc(r.destination||(r.sourceId==='us-nyc-dcas-open-jobs'?'Official data record':'Official notice'))+'</p><small>Last checked '+esc(new Date(r.lastSeenAt).toISOString().slice(0,16).replace('T',' ')+' UTC')+'</small></article>').join('');
  const credits = sources.map(s=>'<p>'+esc(s.name)+' · '+esc(s.jurisdiction)+'<br>'+esc(s.attribution)+(s.credit?' · <a href="'+esc(s.credit)+'">Source and licence</a>':'')+'</p>').join('');
  const matchingRegional = new Set(additional.notices.map(row=>row.sourceId));
  const coverage = country ? [...new Set(sources.filter(source=>
    matchingRegional.has(source.id) || (data.total>0 && approved.has(source.id))
  ).map(source=>source.name).filter(Boolean))] : [];
  const countLabel = total===1 ? 'matching listing' : 'matching listings';
  const countText = total+' '+countLabel+(coverage.length?' from '+coverage.join(', '):' from participating authorities')+'.';
  const stale = country && packets && Object.entries(packets).some(([key,p])=>
    p?.status==='unavailable' && additional.sources.some(source=>source.id===key));
  const refreshMessage = stale ? '<p>The latest source check failed. Results are from the last successful check.</p>' : '';
  const heading = country ? 'Government jobs in '+esc(country) : 'Government jobs by country';
  const nonce = crypto.randomUUID();
  const filterScript = `<script nonce="${nonce}">
    const countrySelect = document.querySelector('select[name="country"]');
    countrySelect.addEventListener('change', () => {
      countrySelect.form.elements.region.value = '';
      countrySelect.form.requestSubmit();
    });
    let expiryTimer;
    function removeExpired(){
      clearTimeout(expiryTimer);
      const now=Date.now();
      let next=Infinity;
      for(const card of document.querySelectorAll('article[data-expires]')){
        const expires=Number(card.dataset.expires);
        if(expires<=now) card.remove();
        else next=Math.min(next,expires);
      }
      if(Number.isFinite(next)) expiryTimer=setTimeout(removeExpired,Math.min(2147483647,next-now));
    }
    removeExpired();
    document.addEventListener('visibilitychange',removeExpired);
    window.addEventListener('pageshow',removeExpired);
    window.addEventListener('pageshow', () => {
      countrySelect.value = new URLSearchParams(location.search).get('country') || '';
    });
  </script>`;
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+heading+' · globalGOV</title><style>'+css+'</style><header><strong>globalGOV</strong><h1>'+heading+'</h1></header><main><form method="get"><label>Country<select aria-label="Country" name="country"><option value="">All countries</option>'+options+'</select></label><label>State, province or region<input name="region" maxlength="90" value="'+esc(region)+'"></label><label>Job title, employer or location<input type="search" name="q" maxlength="60" value="'+esc(q)+'"></label><button>Search jobs</button></form><section><h2>Current vacancies</h2><p>'+esc(countText)+'</p>'+refreshMessage+(jobs||'<p>'+(data.ok?'No matching verified vacancies.':'Vacancy data is temporarily unavailable.')+' See the official portals below.</p>')+'<nav aria-label="Results pages">'+(page>1?pageLink(page-1,'Previous'):'')+(page*pageSize<total?pageLink(page+1,'Next'):'')+'</nav></section><section><h2>Official job portals</h2><ul>'+links+'</ul></section></main><footer>'+credits+'<p>Confirm the closing time and application requirements in the official notice.</p></footer>'+filterScript+'</html>';
  return new Response(request.method==='HEAD'?null:html,{status:data.ok||additional.notices.length?200:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"}});
}
