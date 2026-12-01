# Release status

Assessment date: 2 December 2026. This is an engineering readiness record, not independent certification or production authorization.

| Check | Current evidence | Status |
| --- | --- | --- |
| Unit and integration checks | Run `npm test`; covers source failures, safe candidate generation, source history, recovery, backup and requirement guidance. | Re-run for each commit. |
| Static build | Run `npm run build`; an empty catalogue is intentional if no accepted source has been collected. | Re-run for each commit. |
| Source reliability | Successful prior NYC collections and a 503 on a later attempt. Source version and observation date are distinct. | Sustained operation unverified. |
| Hosted staging | Existing isolated Worker Preview is available; staging changes require exact source provenance and hosted verification. | Partial. |
| Durable recovery | Same-host checkpoint and restore succeeded with a full NYC snapshot. CI is configured to transfer a checkpoint and restore on a separate runner. | Long-term independent backup and periodic restore drills pending. |
| Automated freshness | Candidate cycle and a gated scheduled workflow are implemented; the workflow is not active on the default branch and does not publish. | Pending scheduler activation and isolated publisher. |
| Privacy | Preferences, saved items, notes and assessments are browser-local; the public-source checkpoint contains no browser data. | Storage loss and cross-device recovery remain user-managed. |
| Security | Source-linked output is built through DOM text nodes; preview serves a restrictive CSP and does not require account login. | Independent assessment, dependency and operational security acceptance pending. |
| Accessibility | Semantic headings, labels, disclosure controls, keyboard-operable native controls and a skip link are present. | Independent mobile, keyboard, screen-reader and contrast acceptance pending. |
| Market validation | NYC pilot and comparison protocol prepared. | No participant sessions or outcomes yet. |
| Production release | Previous application and its data remain separate. | Blocked until applicable checks and migration/rollback acceptance pass. |

The scheduled GitHub workflow produces an unpublished candidate only. GitHub artifact retention is short and subject to shared account storage; it is not a substitute for an independently retained backup. The workflow cannot independently replace or roll back the Cloudflare Preview. No production deployment is authorized by passing CI alone.
