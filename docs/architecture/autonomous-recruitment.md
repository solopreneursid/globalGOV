# Autonomous recruitment engine — first implementation increment

Core module is deterministic standard JavaScript. It has no cloud or recruitment intermediary dependency. Scheduler selects eligible due sources under per-slot and daily fetch/byte reservations, prioritizes overdue work, and backs off restricted sources. Reservations are inputs from a durable runner; this pure planner does not itself reserve concurrent execution. Existing zero-cost collector's durable slot ledger remains a separate subsystem; integration is required before runtime activation.

Lifecycle decisions distinguish expiry, stale visibility and official cancellation. Complete snapshot membership can hide a missing item, never fabricate withdrawal. Source-specific validation and reuse are mandatory. Static publication no longer requires UK health when a healthy approved Indian source has actual eligible records. An entirely empty/failed catalogue still fails closed. Current static manifest legacy source field is retained for compatibility; sources array is authoritative.

Cleanup implements dry-run by default and one bounded atomic batch of old revisions attached to closed notices. No job records, user data, source audits or backups are deleted. The existing scheduled Worker and portable runtime lifecycle now call the bounded cleanup implementation; expiry updates are also limited to 250 rows per invocation. The public snapshot independently excludes all expired deadlines even if a maintenance backlog remains. The deployment helper includes the new module. Hosted Worker deployment has not been performed; no live cleanup writes authorized by this PR.

Next: wire planner into durable scheduler, measure actual requests/bytes and DB writes, integrate cleanup with recovery gate and portable migration tests, onboard new real sources, verify unattended execution. Meghalaya PSC live research found two reachable PDFs but identity extraction failed; do not activate. No new service, credential, DB or spend, no production authorization.

## Durable runner

Added an opt-in portable one-shot Node/PostgreSQL runner. Existing SQL ingest audit table provides one atomic claim per three-hour slot, including crash reservations. Uses approved DfE and ISRO collectors; source failures are isolated; raw transport has a fixed per-slot fetch/byte allocation. This is a separate runner candidate, not installed alongside the existing scheduler. Never run both against the same database. Download cap is enforced after each chunk (one chunk may overshoot); provider DB row billing and legacy usage still need separate budgets. No real new source approval, no production activation. Run only after exclusive scheduler cutover and acceptance with GLOBALGOV_AUTONOMOUS_RUNNER=true node autonomous-runner.mjs. 

## Owned authority registry

Extracted the duplicated national directory into a single owned registry shared by the Worker and static UI. Added Meghalaya PSC as directory-only, explicit country codes and jurisdiction groups, including state, province, territory and municipal levels. The directory is not global completeness or collection approval. Added deterministic duplicate grouping for explicit issuer aliases and exact issuing references; conflicting evidence quarantines rather than overwrites. It is not yet wired to the active catalogue (current adapters do not emit verified cross-source reference assertions). 

## Discovery and portable execution verification

The runner now reuses the exact approved source HTML/XML response for bounded discovery, retaining candidate links and response hashes in its existing slot audit only after the source run succeeds. No second fetch or automatic source enrollment. Independent PostgreSQL concurrent-claim and execution test added to existing disposable database CI. No hosted runtime cutover or new infrastructure. The actual MPSC PDFs have zero extractable text (native run 46332109000); scan extraction and independently validated corrigenda remain necessary before publication.

## Shared runtime integration

Moved autonomous runtime core and link discovery to standard Web APIs, retaining the Node/PostgreSQL entry point. Existing hosted cron and portable scheduler have an explicit mutually exclusive GLOBALGOV_AUTONOMOUS_RUNNER mode; legacy slots skip instead of double-collecting. Portable mode retains database source-policy gating. Hosted mode meters D1 row usage after operations, stops subsequent calls when a budget is reached, and keeps reservations outside the per-source count; a single operation may overshoot. Hosted activation remains disabled pending full staging acceptance. Portal reachability and restricted Manitoba research collection are not performed in this mode. Bounded database retention and maintenance must be verified separately before activation; no new credentials, hosting or production authorization.

Runtime integration also applies bounded expiry and revision cleanup inside the claimed autonomous slot, and restricts the portable transport to the actual reviewed source host/path/content policy. DfE expiry capped at 250 rows per call. Source history queries now share the D1 usage meter. The claim/final audit statements remain outside the meter. Source policies still cannot be automatically approved.

## Staging cutover hardening

Explicit staging-only autonomous mode binding is preserved by deployment tooling. Legacy UK :20 to autonomous :00 cutover has a 2h40 gap; due threshold is 2h30. Native DfE collection reserves a source audit before writes, closing the publication gate if interrupted. No production change. Existing approved source scope unchanged.

Hosted run 46357201554 detected an older alias generation after upload. Require HTTP cache revalidation for catalogue assets and allow up to nine ten-second propagation retries for a valid older manifest, with exact generation required before all hosted checks. A newer generation is never accepted as this release. No change to source eligibility or production authorization.

## Native cutover rehearsal

A one-shot native compatibility workflow executes the exact approved runtime collectors against real official source responses and an ephemeral SQLite database with the existing schema. No production data, secrets, additional recurring schedules or deployment. This is a compatibility rehearsal, not evidence of unattended scheduled operation. Any source failure blocks cutover acceptance until assessed.
