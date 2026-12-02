# Source registry

## NYC Jobs public dataset — candidate for a first live integration

- Publisher: NYC Department of Citywide Administrative Services, via NYC Open Data.
- Dataset and identifier: https://data.cityofnewyork.us/City-Government/Jobs-NYC-Postings/kpav-sd4t
- API: https://data.cityofnewyork.us/resource/kpav-sd4t.json
- Metadata: https://data.cityofnewyork.us/api/views/kpav-sd4t.json
- Career portal: https://cityjobs.nyc.gov/
- Source use basis: NYC's Open Data Technical Standards Manual §2.3.2 describes published datasets as available for public use: https://www.nyc.gov/content/dam/nycgov/opendata/downloads/open-data-coordinators/NYC_OpenData_TechnicalStandardsManual.pdf
- Attribution: NYC Department of Citywide Administrative Services, Jobs NYC Postings, source version and observed timestamp displayed with data. Transformation: restrict to externally posted records, select and normalize fields, and compare successive complete observations.
- Dataset description: external and internal positions; this implementation excludes internal postings. Its published update frequency is weekly. The dataset can lag the recruitment site. A blank `post_until` is described by the publisher as post-until-filled; it does not establish that a job remains open.
- Limits: one collector at a time, at most 30 pages of 500 records, one metadata request before and after, 12 MiB per page, 64 MiB per collection, and 15-second request timeouts. A whole collection may use at most two retries for temporary failures, with bounded backoff and respect for short `Retry-After` values. No authenticated access, budget or registration required by this implementation. A proposed scheduler is present in the draft but is not active.
- Verification: source policy researched 2026-12-01. Initial GitHub Actions attempts returned HTTP 503, and a later run found conflicting external rows sharing a job reference. After conflict quarantine was added, isolated live checks accepted 1,373 unambiguous postings and withheld one conflicting reference; the source version was 2026-11-24 20:01 UTC. On 2026-12-01, two additional live collections succeeded, including one through the local refresh and validation pipeline. Earlier timeouts and HTTP 503 responses mean these checks do not establish sustained availability. Full schema compatibility, rights at launch, date interpretation and completeness still require staging review. No coverage claim is made until that succeeds.
- Recovery rehearsal: on 2026-12-01, an isolated live refresh accepted 1,373 postings and quarantined one conflicting reference. The checkpoint was exported, restored on the same host and refreshed again from the source; the restored database retained both accepted observations. The dataset version remained 2026-11-24 20:01 UTC. This was not an off-host or cross-provider recovery test and does not establish an automated schedule.
- On 2026-12-02, one subsequent isolated attempt received HTTP 503 from the dataset metadata endpoint after the bounded retry policy. It produced no candidate and did not change the hosted preview. A single success or failure does not establish long-term availability.
- On 2026-12-02, a later pull-request CI run accepted 1,373 postings and withheld one conflicting reference, from the same source version. It transferred a checkpoint as a three-day artifact and successfully restored it on a separate runner; a copy was also restored in another workspace. This demonstrates transport and recovery for that observation, not durable retained backup or automated publishing.
- On 2026-12-02, pull-request CI run 46803924536 collected a newer source version, 2026-12-01 20:01 UTC: 1,355 unambiguous external postings and two conflicting references withheld. The run restored its checkpoint on a separate runner. A trusted copy of that observation was independently replayed onto the retained 2026-11-24 checkpoint, and the resulting checkpoint was restored successfully; the resulting catalogue and detail references match the current hosted preview apart from build time. The two observations support change history, not a conclusion that absent listings were cancelled or that the preview updates automatically.
- On 2026-12-02, manual continuation run 46857047266 downloaded its last accepted checkpoint but timed out during the live source collection; it stored no replacement. The draft collector now retries temporary failures while reading response bodies as well as failures before headers, under the same shared retry and byte limits. The log does not establish which phase of the source response timed out, and the updated retry path has only been exercised in tests.
- On 2026-12-02, manual run 46858291045 succeeded using the updated collector and the previous accepted checkpoint. It retained six observations, accepted 1,355 postings and withheld two conflicting references. Its artifact was independently restored and compared to the earlier history, but the run does not show that the new body-retry path was invoked or that collection is scheduled.

## Adding a source

Confirm the publisher, allowed use and any attribution/access conditions; determine freshness and limits; capture evidence and source version; implement bounded collection; prove completeness and failure behavior; test interpretation against actual official documents. Approval of source rights and a successful collection are separate facts. Do not publish an unverified source simply because it is accessible.

## Potential alternative: France public-service listings

The official [Choisir le Service Public dataset](https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public) is published under Open Licence 2.0 and includes offers submitted directly by public employers as well as offers from partner sites. Its weekly CSV is approximately 145 MB, so a future connector needs bounded streaming, license attribution, source provenance and verified resource-version handling. This is research evidence only: there is no active French connector or coverage claim in this rebuild. Market choice still needs user and competitor validation.

## Official portals linked directly to users

These are curated outbound links, not collected listings or evidence of comprehensive national coverage. The current destinations and scope were checked 2026-12-01.

- Brazil: [Portal do Servidor](https://www.gov.br/servidor/pt-br/acesso-a-informacao/gestao-de-pessoas/concursos-publicos-e-provimento-de-pessoal), federal competition and hiring information.
- France: [Choisir le service public](https://choisirleservicepublic.gouv.fr/nos-offres/), public-service job search; some offers originate from partner sources.
- India: [UPSC examination notifications](https://www.upsc.gov.in/exam-notification/), selected central examinations, not all Indian government recruitment.
- South Africa: [public service vacancy circular](https://www.dpsa.gov.za/newsroom/psvc/), public-service departmental advertisements.
- Spain: [government employment search](https://administracion.gob.es/empleopublico/resultados-empleo), selected public recruitment; municipal inclusion has limits.
