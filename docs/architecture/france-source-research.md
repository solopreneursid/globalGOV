# France recruitment research — 2026-11-29

Source A: Tours Métropole Val de Loire official municipal dataset
- https://www.data.gouv.fr/datasets/offres-demploi-tours-metropole-val-de-loire
- https://data.tours-metropole.fr/explore/dataset/offres-emploi-tmvl/api/
- Explicit Licence Ouverte / Open Licence 2.0, latest observed update November 27, 2026; JSON resource approximately 171 KB. The municipal API is the direct publisher channel; no paid intermediary credentials.
- Candidate-only: validate live metadata, access policy, intranet flag, closing date, source link ownership, complete response, employer scope, and source terms before native ingestion. Do not copy descriptions, personal contacts or raw payloads.
- Also test the municipality's separate offres-emploi-tours dataset; confirm its rights independently before publication.

Source B: national DGAFP Choisir le Service Public dataset
- https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public
- Explicit Licence Ouverte 2.0. Weekly updates; latest resource observed November 22, 2026, approximately 145 MB. Mixed direct employer and partner-supplied offers; no assumption that all partner data is reusable or current.
- Do not fetch full exports on the three-hourly static pipeline. Investigate a bounded official projection or streaming weekly import and individual current-status evidence; not yet an implemented adapter.

NYC retains its existing publication restriction. The modern portal terms and legacy Data Mine notification terms are distinct; applicability is not established. No automatic policy override.

This PR is isolated from main so current preview publication timing and acceptance evidence are not reset. No deployment, D1 writes, paid services, or new credentials are authorized.
