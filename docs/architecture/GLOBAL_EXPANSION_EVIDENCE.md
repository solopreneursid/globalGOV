# Global expansion research evidence

2026-11-30. These are acquisition research routes, not published coverage.

- France: https://www.data.gouv.fr/datasets/les-offres-diffusees-sur-choisir-le-service-public — official DGAFP publisher, Open Licence 2.0, weekly raw data; includes direct public-employer and partner postings. The latest listed CSV is about 145 MB. The metadata adapter discovers the dated resource only; a streaming CSV parser, source eligibility, attribution, deadlines and reconciliation are still needed. No full CSV download in CI.
- Germany (North Rhine-Westphalia): https://open.nrw/dataset/stellenangebote_des_stellenmarkt_nrw_1568013545 — official state and municipal listings, Datenlizenz Deutschland Namensnennung 2.0. Documented endpoint https://api.karriere.nrw/v1.0/opennrw/suche; public access does not require registration, per https://developer.karriere.nrw/. Native schema verification and mapping remain outstanding.
- Spain: the native BOE probe failed with source_response_too_large. The common connector now distinguishes oversized robots responses from oversized dataset responses, without bypassing restrictions or increasing general limits. Native rerun required.

The UI exposes research targets separately from imported job counts. The existing source-specific publication gates are unchanged. No country is declared operational on the basis of directory entries or test fixtures. No new paid services.
