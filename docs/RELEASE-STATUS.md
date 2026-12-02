# Release status

Assessment date: 2 December 2026. This is an engineering readiness record, not independent certification or production authorization.

| Check | Current evidence | Status |
| --- | --- | --- |
| Unit and integration checks | Run `npm test`; covers source failures, safe candidate generation, source history, recovery, backup and requirement guidance. | Re-run for each commit. |
| Static build | Run `npm run build`; an empty catalogue is intentional if no accepted source has been collected. | Re-run for each commit. |
| Source reliability | Successful prior NYC collections and a 503 on a later attempt. Source version and observation date are distinct. | Sustained operation unverified. |
| Hosted staging | The isolated Worker Preview displays 1,355 NYC listings from the 1 December dataset, checked 2 December, and withholds two conflicting references. The requirement guide was opened in a browser; the deployed catalogue matches an independently restored two-observation checkpoint apart from build time. | Available for a limited pilot; mobile and broader accessibility checks remain. |
| Durable recovery | An earlier NYC checkpoint and a later independently collected checkpoint were validated; the later observation was replayed onto the earlier history and the resulting checkpoint was restored. A point-in-time archive was retained separately. | Recurring independent retention and restore drills pending. |
| Automated freshness | Candidate cycle, gated schedule and guarded staging publisher are implemented. The schedule is not on the default branch; this branch does not provision the flags or credentials. The publisher validated a full source package and has simulated API tests. | Inactive; end-to-end cloud publication and operation remain unverified. |
| Privacy | Preferences, saved items, notes and assessments are browser-local; the public-source checkpoint contains no browser data. Saved-list writes stop when the app detects an unreadable list or a previously changed browser tab. | Storage loss and cross-device recovery remain user-managed; the tab check is not an atomic lock. |
| Security | Source-linked output is built through DOM text nodes; preview serves a restrictive CSP and does not require account login. | Independent assessment, dependency and operational security acceptance pending. |
| Accessibility | Semantic headings, labels, disclosure controls, keyboard-operable native controls and a skip link are present. | Independent mobile, keyboard, screen-reader and contrast acceptance pending. |
| Market validation | NYC pilot protocol and browser-local coded notes page prepared. | No participant sessions or outcomes yet. |
| Production release | Previous application and its data remain separate. | Blocked until applicable checks and migration/rollback acceptance pass. |

The workflow can optionally publish to the designated staging Preview after restoring its stored checkpoint and validating the package. Both its schedule and publication are inactive. Publication is restricted to the canonical staging Preview, uses a separate token, probes hosted content and attempts a verified rollback when the failed deployment is still observed as its own. Tests use a simulated API; an actual scheduled deployment and recovery have not been verified. The last-observed deployment check is not an atomic lock against a simultaneous external deployment, so all writers must be coordinated before this path is enabled. GitHub artifact retention is short and subject to shared account storage; it is not a substitute for an independently retained durable backup. No production deployment is authorized by passing CI alone.
