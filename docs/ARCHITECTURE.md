# Career intelligence: design and operating boundaries

## Product decision

A public-sector opportunity may be a role, examination, campaign, candidate pool or programme. One published notice may cover several opportunities; multiple notices may refer to one campaign. The first implementation supports external New York City job postings as an initial data-feasibility test, not as a claim that this is the best market. The public catalogue is read-only. Research and expansion depend on evidence of user need, source rights and operational feasibility.

## Data flow

`source policy → bounded acquisition → validate a complete stable source version → transactional evidence and opportunity reconciliation → static, attributed catalogue → search, self-check and personal list in the browser`

A failed request, unknown source version, inconsistent version during pagination, malformed row, empty feed or large unexplained drop must leave the previous accepted catalogue intact. Disappearance from a full snapshot means only “no longer in this dataset”; it does not prove that the recruitment was cancelled or closed. Conflicting rows sharing a reference are quarantined and excluded, with a distinct event if the reference had been published earlier; they are not treated as closed. A return or a material source change produces an observation event, not a claimed official recruitment milestone. Fetch time and the provider's dataset version are separate. The source is weekly and both retrieval and source version may be old. Direct application links must be official; if no verified per-job link is supplied, link to the official search page and show the job reference.

Temporary connection failures and timeouts before response headers, and selected 5xx or rate-limit responses, receive at most two retries across a whole collection, with bounded backoff. The collector honors a short valid `Retry-After`; if the requested delay exceeds its limit or cannot be interpreted, it stops instead of retrying early. Other failures, including failures while reading a response body, are not retried. Exhausted attempts fail the collection before any database transaction, preserving the last accepted catalogue.

## Data and privacy

- A source policy records the authoritative publication channel, reuse basis, attribution and operational limits; accessibility alone is not permission.
- The relational store separates sources, successful collection runs, opportunities, source evidence and observed change events. Source IDs and opportunity IDs are scoped; campaigns and jurisdictions are distinct model concepts and are not inferred from the NYC feed.
- Eligibility text is retained as evidence, not parsed into a promise. A person's own `yes`, `no`, `unsure` or `unanswered` answer is a private aid and not an eligibility decision. Blank and ambiguous deadlines stay unknown; no relative or holiday-based deadlines are guessed. A stated NYC “post until” date is labelled as the publisher describes it, not as a guaranteed legal cutoff.
- Personal bookmarks, notes, self-checks and application stage never enter the collection database or catalogue. They are stored only in the current browser and are lost if browser data is cleared. Public observed events and private application progress are separate.
- The application makes no requests containing personal information. No analytics, advertising, third-party scripts or fonts are included.

## Technology and trade-offs

Node 24+ with its built-in SQLite and test runner provides a dependency-free collection/build pipeline. SQLite transactions and WAL are suitable for a modest single-writer deployment; a growing multi-writer system would need a database migration. The published experience is static HTML, CSS, JavaScript and a JSON snapshot, suitable for inexpensive hosting or a CDN. It does not support server-side accounts, shared progress, push alerts or continuous live queries. These capabilities require independently designed security, access control and hosting. A scheduled operator may run the collector; no schedule or paid infrastructure is activated by this repository.

## Safety and release

The existing hosted application and databases are separate and are not migrated or cleared by this branch. This is a new implementation, not an API- or storage-compatible deployment. The old repository revision and existing recovery resources remain rollback references. Before any deployment or cutover: verify source access and rights, real production-sized snapshots and freshness, browser accessibility on mobile and desktop, data isolation, repeatable backup/restore, staging and rollback. Never put credentials in Git. When no accepted snapshot is available, the catalogue must be honestly empty. A single successful source run does not establish sustained freshness or coverage.

## Isolated hosted staging

An independently deployed preview can serve a verified static build under the existing canonical Worker, with no D1, secret or other application bindings. It does not deploy a new production version or change the parent's routes and scheduled triggers. The browser accesses compact, independently compressed assets; the catalogue and its content-addressed details are generated from one complete accepted snapshot. The preview visibly states that the data does not update automatically, and applies a restrictive content security policy and no-index headers. Saved items remain browser-local to the preview origin. This is a staging mechanism, not an operating collection service: sustained refresh, resource isolation checks, rollback and the other release gates remain necessary before production cutover.

## Market process

Keep a research log with dated primary sources, competing alternatives and uncertainty. For every proposed market, score severity (25%), demand (20%), permitted reliable data (20%), competitor gaps (15%), cost (10%), and acquisition/revenue (10%). Record the evidence and unknowns behind each score; do not rank markets using invented numbers. Measure task completion and time to an appropriate official application, incorrect/expired results, source freshness and costs. User adoption and willingness to pay require real experiments.

## Candidate intelligence increment

The static export separates a compact catalogue index from content-addressed detail files. Search and preference ranking use the short title, organization, location, category and employment fields; they never download every full notice. Opening an opportunity loads its evidence-linked detail from the same origin. A missing or mismatched detail is reported as unavailable, leaving the official source link and private notes accessible. Detail paths are derived from the content hash and must not accept external URLs.

On saving an opportunity, a browser stores a baseline of non-sensitive public field signatures and the accepted source version alongside the user's local notes. A later, newer accepted version can be compared with that baseline to identify changes to dates, requirements, application guidance or other details. Users explicitly acknowledge a reviewed version; stale, missing, conflicted and unavailable sources are distinct states and do not establish closure or cancellation. Complete quarantine identifiers are recorded per collection so a withheld record is not presented as missing. Older snapshots without sufficient quarantine evidence report an unknown status instead. Existing saved entries without a baseline remain available but cannot claim retrospective change tracking.

Preferences are optional, stored on the device, and rank explicit text matches in displayed fields. They do not decide eligibility, hide results, infer qualifications or transmit a profile. The requirements view keeps official narrative intact and allows separate user-entered assessments for qualification and residency evidence. These are self-assessments, not determinations by the recruiting organization. Missing evidence remains unknown; ambiguous natural language is not automatically converted into hard requirements.

For the NYC dataset, an optional upcoming-date filter compares calendar dates in the source jurisdiction, including today through seven days ahead, and shows the nearest dates first. It neither infers a closing hour nor treats the date as proof that applications remain open. Unknown or unparseable dates remain visible when that filter is off. Calendar-day arithmetic deliberately avoids daylight-saving hour differences. Other sources require their own verified jurisdiction and date semantics before this behavior is reused.

The database keeps source-normalized revisions and records which public fields changed between complete accepted snapshots. Public observation history remains separate from user-entered application stages. This is evidence of what the dataset showed at a particular observation time, not an independently verified official amendment. The collection pipeline remains isolated until repeated live, persistence, recovery and release checks have passed.

Very long source text is bounded before storage. Excerpts at the limit are labelled as possibly shortened, and users are directed to the official source. For the four collected text fields—minimum qualifications, residency, description and application instructions—the collector also records normalized full-text digests. This allows later complete snapshots and newly reviewed personal baselines to detect changes beyond a displayed excerpt without publishing the entire text. Other source fields are not covered. Old snapshots have no full-text evidence: the database migration adds an unknown baseline rather than inventing one, and a user must explicitly start full-text tracking after reviewing the current version. Conflicting duplicate rows within a snapshot are still compared using their full source text.

Snapshot compatibility uses the existing normalized-content fingerprint and an additional full-text fingerprint. When a legacy snapshot lacks the latter, the first compatible collection establishes it; subsequent collections cannot change either fingerprint without a newer source version. Revisions and public change observations are written transactionally, including changes to the full text after an excerpt boundary.
