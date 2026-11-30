# Global acquisition roadmap — 2026-11-30

Founder grants full architectural and product-change authority within globalGOV, including frontend, backend, features, and greenfield replacement; preserve recoverable data, avoid unrelated project changes, maintain zero incremental spend target and production gate. Source restrictions must not trigger routine founder intervention.

The owned `global-coverage-plan.mjs` defines 26 national/international targets and 353 first-level regional targets across 16 countries. This is a backlog and coverage-gap model, not an operational source registry or claim of comprehensive coverage. Codes are stable internal geography identifiers, not an assertion of uniform ISO codes. Location of a federal job does not establish that a state government recruited it. Track issuing tier separately. Regional lists for remaining countries and second-level provinces, municipalities and institutions remain to be enumerated. EU coverage is institutional, not equivalent to national coverage.

| Target | Primary official research evidence | Alternative evidence | Approach | Policy status |
|---|---|---|---|---|
| India (IN) | https://www.ncs.gov.in/pages/govt-job-vacancies.aspx | https://employmentnews.gov.in/newemp/home.aspx | official directory to ministry and PSC advertisements; HTML/PDF/OCR | mixed |
| United States (US) | https://developer.usajobs.gov/api-reference/job-apis | https://data.cityofnewyork.us/City-Government/Jobs-NYC-Postings/kpav-sd4t | federal API requires key; prioritize state and municipal open data | mixed |
| United Kingdom (GB) | https://teaching-vacancies.service.gov.uk/jobs | https://www.civil-service-careers.gov.uk/ | DfE active; devolved government and local authority feeds | mixed |
| Canada (CA) | https://www.canada.ca/en/services/jobs/opportunities/government.html | https://www.jobbank.gc.ca/jobsearch/ | government-employer filters; provincial portals; verify source reuse | mixed |
| Germany (DE) | https://developer.karriere.nrw/ | https://www.service.bund.de/ | state JSON APIs; federal and municipal authority discovery | open_dataset_candidate |
| France (FR) | https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public | https://choisirleservicepublic.gouv.fr/ | weekly licensed CSV; direct employer and partner records distinguish; stream bounded files | open_dataset_candidate |
| Spain (ES) | https://www.boe.es/datosabiertos/api/api.php | https://administracion.gob.es/empleopublico/resultadosEmpleo | daily official gazette II.B and official public employment search; resolve opening notices/deadlines | open_dataset_candidate |
| Italy (IT) | https://www.inpa.gov.it/ | https://www.funzionepubblica.gov.it/ | central public competitions, regional/local filter; applicant personal information excluded | policy_assessment |
| Australia (AU) | https://www.apsjobs.gov.au/ | https://www.apsc.gov.au/working-aps/information-aps-employment/guidance-and-information-recruitment/public-service-gazette-requirements | federal gazette and agency/state recruitment pages | policy_assessment |
| South Africa (ZA) | https://www.gov.za/about-government/government-jobs | https://www.gov.za/nso/government-jobs-week | weekly national and provincial circular; PDF headings; source conditions review | policy_assessment |
| Japan (JP) | https://www.jinji.go.jp/saiyo/saiyo/sonota/koubo_joho.html | https://www8.cao.go.jp/jinzai/kouryu/link.html | ministry table; prefectural commissions; Japanese era and calendar dates | policy_assessment |
| South Korea (KR) | https://www.gojobs.go.kr/ | https://www.gojobs.go.kr/emplyInfo.do?menuNo=610&mngrMenuYn=N&selMenuNo=600 | national, local and public institution channels; distinguish exam stages | policy_assessment |
| Brazil (BR) | https://www.gov.br/imprensanacional/pt-br | https://dados.gov.br/ | public gazette notices; state gazettes; INLabs credentials avoided unless approved | policy_assessment |
| Mexico (MX) | https://www.diariooficial.gob.mx/vacantes.php | https://www.diariooficial.gob.mx/ | federal vacancy notices; state gazettes and issuing agencies | policy_assessment |
| Indonesia (ID) | https://www.bkn.go.id/layanan/SIASN/ | https://bkd.ntbprov.go.id/home | BKN and regional staffing authority announcements; public documents only | policy_assessment |
| Argentina (AR) | https://www.argentina.gob.ar/desregulacion/transformacion/desarrollo-y-modernizacion/concursar | https://www.argentina.gob.ar/jefatura/gestion-y-empleo-publico/empleadopublico | national public competitions plus provincial official bulletins | policy_assessment |
| Türkiye (TR) | https://kariyerkapisi.gov.tr/sss | https://kariyerkapisi.gov.tr/ | public vacancy announcements, issuing agencies and provincial portals | policy_assessment |
| New Zealand (NZ) | https://jobs.govt.nz/ | https://jobs.govt.nz/portal/copyright.html | central ads explicitly excluded from general licence; prefer issuing authority channels with independent reuse basis | restricted_channel |
| Singapore (SG) | https://www.careers.gov.sg/join-us/ | https://www.careers.gov.sg/terms-of-use/ | central content restrictions; independent ministry/public agency permitted sources | restricted_channel |
| Pakistan (PK) | https://www.njp.gov.pk/ | https://njp.gov.pk/ | national portal; provincial commissions; public notices | policy_assessment |
| Bangladesh (BD) | https://alljobs.teletalk.com.bd/ | https://vas.teletalk.com.bd/clientLivejobs.php | state-operated application index and issuing authority circulars; avoid login | policy_assessment |
| Saudi Arabia (SA) | https://moe.gov.sa/ar/ministry/national-transformation/employmentstrategy | https://www.mewa.gov.sa/ar/Ministry/AboutMinistry/Employment/CareerOpportunities/Pages/default.aspx | official ministry referral to Jadarat; no private records; seek public official announcements | policy_assessment |
| United Arab Emirates (AE) | https://www.fahr.gov.ae/en/about-us/jobs/ | https://federaljobs.gov.ae/en/ | federal portal requires registration to browse; prioritize permitted emirate and agency public notices | restricted_channel |
| China (CN) | https://legalinfo.moj.gov.cn/zhfxfzzx/fzzxyw/202610/t20261013_540645.html | https://www.gov.cn/ | national examination announcements; provincial authority verification; public documents | policy_assessment |
| Poland (PL) | https://www.gov.pl/web/premier/nabory-w-sluzbie-cywilnej | https://rekrutacje.gov.pl/ | new central recruitment system; regional office and public institution notices | policy_assessment |
| European Union (EU) | https://eu-careers.europa.eu/en | https://europa.eu/ | EU institutions only; separate from member state civil service | policy_assessment |

## Execution decisions

- Scale with centralized source bundles rather than per-jurisdiction recurring crawls. Open data and official gazettes before generic pages; one official response can map to multiple verified issuing jurisdictions.
- Spain BOE open data terms https://www.boe.es/informacion/aviso_legal/index.php?lang=es; separate new calls from results/appointments and confirm actual deadlines from official text before treating as vacancies.
- France weekly dataset contains both direct and partner-submitted records. License is explicitly Open Licence 2.0; stream bounded CSV and filter only appropriately attributable public employer records, with date/current membership verified. Current large file cannot fit existing per-response 2 MiB transport budget; define a separate weekly bounded byte allocation only after cost measurement.
- South Africa weekly circular includes provincial administrations. Government website terms https://www.gov.za/terms-and-conditions-use have attribution and commercial-use conditions; source-specific notice rights assessment still required. New Zealand central jobs portal explicitly excludes advertisements from its general license. Singapore Careers@Gov has restricted use conditions. UAE federal portal registration required for browsing. Find independently permitted alternatives rather than ask founder for routine permission.
- NYC already published in verified hosted preview run 46360433971: 3366 total UK/NYC notices. No broader US state coverage claim. Germany NRW native API currently uses count/pages/items instead of documented legacy shape; inspect pagination and field schema without guessing. MPSC scan corroboration is not yet a full notice ingestion pipeline.
- The target model deliberately separates no imported vacancies from unassessed coverage and partial observed recruitment. Actual collection and publication for additional targets remain pending. No new infrastructure, credentials, jobs, or recurring workflow activated in this commit.

## First centralized gazette probe

Spanish BOE native research probe requests one specific published-day summary (2026-11-27), using official documented API https://www.boe.es/datosabiertos/api/api.php and its reuse terms. Strict II.B opening-call classification; excludes results, corrections and appointments. Records remain research candidates with no invented deadlines; full source-document date extraction and amendment tracking required before active vacancy publication. No new live writes or recurring schedule.
