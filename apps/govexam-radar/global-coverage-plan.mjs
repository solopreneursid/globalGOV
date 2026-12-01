// Owned acquisition roadmap. Targets are not observed source coverage.
// Local stable target codes; not all codes claim ISO 3166-2 conformance.
const rows=[
  [
    "IN",
    "India",
    "https://www.ncs.gov.in/pages/govt-job-vacancies.aspx",
    "https://employmentnews.gov.in/newemp/home.aspx",
    "official directory to ministry and PSC advertisements; HTML/PDF/OCR",
    "mixed",
    "daily"
  ],
  [
    "US",
    "United States",
    "https://developer.usajobs.gov/api-reference/job-apis",
    "https://data.cityofnewyork.us/City-Government/Jobs-NYC-Postings/kpav-sd4t",
    "federal API requires key; prioritize state and municipal open data",
    "mixed",
    "daily"
  ],
  [
    "GB",
    "United Kingdom",
    "https://teaching-vacancies.service.gov.uk/jobs",
    "https://www.civil-service-careers.gov.uk/",
    "DfE active; devolved government and local authority feeds",
    "mixed",
    "daily"
  ],
  [
    "CA",
    "Canada",
    "https://www.canada.ca/en/services/jobs/opportunities/government.html",
    "https://www.jobbank.gc.ca/jobsearch/",
    "government-employer filters; provincial portals; verify source reuse",
    "mixed",
    "daily"
  ],
  [
    "DE",
    "Germany",
    "https://developer.karriere.nrw/",
    "https://www.service.bund.de/",
    "state JSON APIs; federal and municipal authority discovery",
    "open_dataset_candidate",
    "daily"
  ],
  [
    "FR",
    "France",
    "https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public",
    "https://choisirleservicepublic.gouv.fr/",
    "weekly licensed CSV; direct employer and partner records distinguish; stream bounded files",
    "open_dataset_candidate",
    "weekly"
  ],
  [
    "ES",
    "Spain",
    "https://www.boe.es/datosabiertos/api/api.php",
    "https://administracion.gob.es/empleopublico/resultadosEmpleo",
    "daily official gazette II.B and official public employment search; resolve opening notices/deadlines",
    "open_dataset_candidate",
    "daily"
  ],
  [
    "IT",
    "Italy",
    "https://www.inpa.gov.it/",
    "https://www.funzionepubblica.gov.it/",
    "central public competitions, regional/local filter; applicant personal information excluded",
    "policy_assessment",
    "daily"
  ],
  [
    "AU",
    "Australia",
    "https://www.apsjobs.gov.au/",
    "https://www.apsc.gov.au/working-aps/information-aps-employment/guidance-and-information-recruitment/public-service-gazette-requirements",
    "federal gazette and agency/state recruitment pages",
    "policy_assessment",
    "daily"
  ],
  [
    "ZA",
    "South Africa",
    "https://www.gov.za/about-government/government-jobs",
    "https://www.gov.za/nso/government-jobs-week",
    "weekly national and provincial circular; PDF headings; source conditions review",
    "policy_assessment",
    "weekly"
  ],
  [
    "JP",
    "Japan",
    "https://www.jinji.go.jp/saiyo/saiyo/sonota/koubo_joho.html",
    "https://www8.cao.go.jp/jinzai/kouryu/link.html",
    "ministry table; prefectural commissions; Japanese era and calendar dates",
    "policy_assessment",
    "daily"
  ],
  [
    "KR",
    "South Korea",
    "https://www.gojobs.go.kr/",
    "https://www.gojobs.go.kr/emplyInfo.do?menuNo=610&mngrMenuYn=N&selMenuNo=600",
    "national, local and public institution channels; distinguish exam stages",
    "policy_assessment",
    "daily"
  ],
  [
    "BR",
    "Brazil",
    "https://www.gov.br/imprensanacional/pt-br",
    "https://dados.gov.br/",
    "public gazette notices; state gazettes; INLabs credentials avoided unless approved",
    "policy_assessment",
    "daily"
  ],
  [
    "MX",
    "Mexico",
    "https://www.diariooficial.gob.mx/vacantes.php",
    "https://www.diariooficial.gob.mx/",
    "federal vacancy notices; state gazettes and issuing agencies",
    "policy_assessment",
    "daily"
  ],
  [
    "ID",
    "Indonesia",
    "https://www.bkn.go.id/layanan/SIASN/",
    "https://bkd.ntbprov.go.id/home",
    "BKN and regional staffing authority announcements; public documents only",
    "policy_assessment",
    "daily"
  ],
  [
    "AR",
    "Argentina",
    "https://www.argentina.gob.ar/desregulacion/transformacion/desarrollo-y-modernizacion/concursar",
    "https://www.argentina.gob.ar/jefatura/gestion-y-empleo-publico/empleadopublico",
    "national public competitions plus provincial official bulletins",
    "policy_assessment",
    "daily"
  ],
  [
    "TR",
    "Türkiye",
    "https://kariyerkapisi.gov.tr/sss",
    "https://kariyerkapisi.gov.tr/",
    "public vacancy announcements, issuing agencies and provincial portals",
    "policy_assessment",
    "daily"
  ],
  [
    "NZ",
    "New Zealand",
    "https://jobs.govt.nz/",
    "https://jobs.govt.nz/portal/copyright.html",
    "central ads explicitly excluded from general licence; prefer issuing authority channels with independent reuse basis",
    "restricted_channel",
    "daily"
  ],
  [
    "SG",
    "Singapore",
    "https://www.careers.gov.sg/join-us/",
    "https://www.careers.gov.sg/terms-of-use/",
    "central content restrictions; independent ministry/public agency permitted sources",
    "restricted_channel",
    "daily"
  ],
  [
    "PK",
    "Pakistan",
    "https://www.njp.gov.pk/",
    "https://njp.gov.pk/",
    "national portal; provincial commissions; public notices",
    "policy_assessment",
    "daily"
  ],
  [
    "BD",
    "Bangladesh",
    "https://alljobs.teletalk.com.bd/",
    "https://vas.teletalk.com.bd/clientLivejobs.php",
    "state-operated application index and issuing authority circulars; avoid login",
    "policy_assessment",
    "daily"
  ],
  [
    "SA",
    "Saudi Arabia",
    "https://moe.gov.sa/ar/ministry/national-transformation/employmentstrategy",
    "https://www.mewa.gov.sa/ar/Ministry/AboutMinistry/Employment/CareerOpportunities/Pages/default.aspx",
    "official ministry referral to Jadarat; no private records; seek public official announcements",
    "policy_assessment",
    "daily"
  ],
  [
    "AE",
    "United Arab Emirates",
    "https://www.fahr.gov.ae/en/about-us/jobs/",
    "https://federaljobs.gov.ae/en/",
    "federal portal requires registration to browse; prioritize permitted emirate and agency public notices",
    "restricted_channel",
    "daily"
  ],
  [
    "CN",
    "China",
    "https://legalinfo.moj.gov.cn/zhfxfzzx/fzzxyw/202610/t20261013_540645.html",
    "https://www.gov.cn/",
    "national examination announcements; provincial authority verification; public documents",
    "policy_assessment",
    "daily"
  ],
  [
    "PL",
    "Poland",
    "https://www.gov.pl/web/premier/nabory-w-sluzbie-cywilnej",
    "https://rekrutacje.gov.pl/",
    "new central recruitment system; regional office and public institution notices",
    "policy_assessment",
    "daily"
  ],
  [
    "EU",
    "European Union",
    "https://eu-careers.europa.eu/en",
    "https://europa.eu/",
    "EU institutions only; separate from member state civil service",
    "policy_assessment",
    "daily"
  ]
];
const subdivisions={
  "IN": "AN:Andaman and Nicobar Islands|AP:Andhra Pradesh|AR:Arunachal Pradesh|AS:Assam|BR:Bihar|CH:Chandigarh|CG:Chhattisgarh|DH:Dadra and Nagar Haveli and Daman and Diu|DL:Delhi|GA:Goa|GJ:Gujarat|HR:Haryana|HP:Himachal Pradesh|JK:Jammu and Kashmir|JH:Jharkhand|KA:Karnataka|KL:Kerala|LA:Ladakh|LD:Lakshadweep|MP:Madhya Pradesh|MH:Maharashtra|MN:Manipur|ML:Meghalaya|MZ:Mizoram|NL:Nagaland|OD:Odisha|PY:Puducherry|PB:Punjab|RJ:Rajasthan|SK:Sikkim|TN:Tamil Nadu|TS:Telangana|TR:Tripura|UP:Uttar Pradesh|UK:Uttarakhand|WB:West Bengal",
  "US": "AL:Alabama|AK:Alaska|AZ:Arizona|AR:Arkansas|CA:California|CO:Colorado|CT:Connecticut|DE:Delaware|FL:Florida|GA:Georgia|HI:Hawaii|ID:Idaho|IL:Illinois|IN:Indiana|IA:Iowa|KS:Kansas|KY:Kentucky|LA:Louisiana|ME:Maine|MD:Maryland|MA:Massachusetts|MI:Michigan|MN:Minnesota|MS:Mississippi|MO:Missouri|MT:Montana|NE:Nebraska|NV:Nevada|NH:New Hampshire|NJ:New Jersey|NM:New Mexico|NY:New York|NC:North Carolina|ND:North Dakota|OH:Ohio|OK:Oklahoma|OR:Oregon|PA:Pennsylvania|RI:Rhode Island|SC:South Carolina|SD:South Dakota|TN:Tennessee|TX:Texas|UT:Utah|VT:Vermont|VA:Virginia|WA:Washington|WV:West Virginia|WI:Wisconsin|WY:Wyoming|DC:District of Columbia|AS:American Samoa|GU:Guam|MP:Northern Mariana Islands|PR:Puerto Rico|VI:US Virgin Islands",
  "CA": "AB:Alberta|BC:British Columbia|MB:Manitoba|NB:New Brunswick|NL:Newfoundland and Labrador|NS:Nova Scotia|NT:Northwest Territories|NU:Nunavut|ON:Ontario|PE:Prince Edward Island|QC:Quebec|SK:Saskatchewan|YT:Yukon",
  "AU": "ACT:Australian Capital Territory|NSW:New South Wales|NT:Northern Territory|QLD:Queensland|SA:South Australia|TAS:Tasmania|VIC:Victoria|WA:Western Australia",
  "DE": "BW:Baden-Württemberg|BY:Bavaria|BE:Berlin|BB:Brandenburg|HB:Bremen|HH:Hamburg|HE:Hesse|MV:Mecklenburg-Western Pomerania|NI:Lower Saxony|NW:North Rhine-Westphalia|RP:Rhineland-Palatinate|SL:Saarland|SN:Saxony|ST:Saxony-Anhalt|SH:Schleswig-Holstein|TH:Thuringia",
  "GB": "ENG:England|SCT:Scotland|WLS:Wales|NIR:Northern Ireland",
  "ZA": "EC:Eastern Cape|FS:Free State|GP:Gauteng|KZN:KwaZulu-Natal|LP:Limpopo|MP:Mpumalanga|NC:Northern Cape|NW:North West|WC:Western Cape",
  "BR": "AC:Acre|AL:Alagoas|AP:Amapá|AM:Amazonas|BA:Bahia|CE:Ceará|DF:Federal District|ES:Espírito Santo|GO:Goiás|MA:Maranhão|MT:Mato Grosso|MS:Mato Grosso do Sul|MG:Minas Gerais|PA:Pará|PB:Paraíba|PR:Paraná|PE:Pernambuco|PI:Piauí|RJ:Rio de Janeiro|RN:Rio Grande do Norte|RS:Rio Grande do Sul|RO:Rondônia|RR:Roraima|SC:Santa Catarina|SP:São Paulo|SE:Sergipe|TO:Tocantins",
  "MX": "AGU:Aguascalientes|BCN:Baja California|BCS:Baja California Sur|CAM:Campeche|CHP:Chiapas|CHH:Chihuahua|CMX:Mexico City|COA:Coahuila|COL:Colima|DUR:Durango|GUA:Guanajuato|GRO:Guerrero|HID:Hidalgo|JAL:Jalisco|MEX:State of Mexico|MIC:Michoacán|MOR:Morelos|NAY:Nayarit|NLE:Nuevo León|OAX:Oaxaca|PUE:Puebla|QUE:Querétaro|ROO:Quintana Roo|SLP:San Luis Potosí|SIN:Sinaloa|SON:Sonora|TAB:Tabasco|TAM:Tamaulipas|TLA:Tlaxcala|VER:Veracruz|YUC:Yucatán|ZAC:Zacatecas",
  "AE": "AZ:Abu Dhabi|AJ:Ajman|DU:Dubai|FU:Fujairah|RK:Ras Al Khaimah|SH:Sharjah|UQ:Umm Al Quwain",
  "ES": "AN:Andalusia|AR:Aragon|AS:Asturias|CB:Cantabria|CE:Ceuta|CL:Castile and León|CM:Castilla-La Mancha|CN:Canary Islands|CT:Catalonia|EX:Extremadura|GA:Galicia|IB:Balearic Islands|MC:Murcia|MD:Madrid|ML:Melilla|NC:Navarre|PV:Basque Country|RI:La Rioja|VC:Valencian Community",
  "JP": "01:Hokkaido|02:Aomori|03:Iwate|04:Miyagi|05:Akita|06:Yamagata|07:Fukushima|08:Ibaraki|09:Tochigi|10:Gunma|11:Saitama|12:Chiba|13:Tokyo|14:Kanagawa|15:Niigata|16:Toyama|17:Ishikawa|18:Fukui|19:Yamanashi|20:Nagano|21:Gifu|22:Shizuoka|23:Aichi|24:Mie|25:Shiga|26:Kyoto|27:Osaka|28:Hyogo|29:Nara|30:Wakayama|31:Tottori|32:Shimane|33:Okayama|34:Hiroshima|35:Yamaguchi|36:Tokushima|37:Kagawa|38:Ehime|39:Kochi|40:Fukuoka|41:Saga|42:Nagasaki|43:Kumamoto|44:Oita|45:Miyazaki|46:Kagoshima|47:Okinawa",
  "KR": "11:Seoul|26:Busan|27:Daegu|28:Incheon|29:Gwangju|30:Daejeon|31:Ulsan|41:Gyeonggi|42:Gangwon|43:North Chungcheong|44:South Chungcheong|45:North Jeolla|46:South Jeolla|47:North Gyeongsang|48:South Gyeongsang|49:Jeju|50:Sejong",
  "AR": "A:Salta|B:Buenos Aires Province|C:Buenos Aires City|D:San Luis|E:Entre Ríos|F:La Rioja|G:Santiago del Estero|H:Chaco|J:San Juan|K:Catamarca|L:La Pampa|M:Mendoza|N:Misiones|P:Formosa|Q:Neuquén|R:Río Negro|S:Santa Fe|T:Tucumán|U:Chubut|V:Tierra del Fuego|W:Corrientes|X:Córdoba|Y:Jujuy|Z:Santa Cruz",
  "FR": "ARA:Auvergne-Rhône-Alpes|BFC:Bourgogne-Franche-Comté|BRE:Brittany|CVL:Centre-Val de Loire|COR:Corsica|GES:Grand Est|HDF:Hauts-de-France|IDF:Île-de-France|NOR:Normandy|NAQ:Nouvelle-Aquitaine|OCC:Occitanie|PDL:Pays de la Loire|PAC:Provence-Alpes-Côte d’Azur|GUA:Guadeloupe|MAR:Martinique|GUF:French Guiana|LRE:Réunion|MAY:Mayotte",
  "IT": "21:Piedmont|23:Aosta Valley|25:Lombardy|32:Trentino-Alto Adige|34:Veneto|36:Friuli-Venezia Giulia|42:Liguria|45:Emilia-Romagna|52:Tuscany|55:Umbria|57:Marche|62:Lazio|65:Abruzzo|67:Molise|72:Campania|75:Apulia|77:Basilicata|78:Calabria|82:Sicily|88:Sardinia"
};
export const COUNTRY_PLANS=Object.freeze(rows.map(([code,country,primary,alternative,strategy,policy,cadence])=>Object.freeze({code,country,primary,alternative,strategy,policy,cadence,coverage:"unverified_target"})));
export const JURISDICTION_TARGETS=Object.freeze(COUNTRY_PLANS.flatMap(c=>[{id:c.code,countryCode:c.code,name:c.country,tier:"national",state:"target"},...(subdivisions[c.code]||"").split("|").filter(Boolean).map(x=>{const [id,name]=x.split(":");return {id:c.code+"-"+id,countryCode:c.code,name,tier:"regional",state:"target"};})]).map(Object.freeze));
export function coverageGaps(observed=[]){
 if(!Array.isArray(observed)||observed.length>10000)throw Error("invalid_coverage_observations");
 const targets=new Set(JURISDICTION_TARGETS.map(t=>t.id)),counts=new Map();
 for(const x of observed){
  if(!targets.has(x?.jurisdictionId)||!Number.isSafeInteger(x.currentNotices)||x.currentNotices<0||counts.has(x.jurisdictionId))throw Error("invalid_coverage_observation");
  counts.set(x.jurisdictionId,x.currentNotices);
 }
 return JURISDICTION_TARGETS.map(t=>({...t,currentNotices:counts.get(t.id)??null,state:counts.get(t.id)>0?"observed_partial":counts.has(t.id)?"no_current_imported_notices":"target"}));
}
