# globalGOV

A fresh start for an independent public-sector career intelligence platform. The goal is to help people discover opportunities, understand publicly available requirements and take the next step through official channels. See [the product direction](docs/PRODUCT-DIRECTION.md), [architecture](docs/ARCHITECTURE.md), [source registry](docs/SOURCES.md), [NYC pilot](docs/NYC-PILOT.md), [market decision](docs/MARKET-DECISION.md), and [release status](docs/RELEASE-STATUS.md).

This branch replaces the former application source. It is an early, limited implementation, not a complete global service. Isolated collections of the NYC Jobs public dataset have succeeded, but intermittent source failures have also occurred; sustained operation, production deployment, market priority and user outcomes remain unverified. People can search, optionally rank results using private preferences, find upcoming source dates, inspect attributed evidence, make their own requirements assessments, and maintain a browser-only application list. Newer accepted snapshots can highlight observed changes since a saved item was last reviewed. No private application status is retrieved from government sites. The application does not determine eligibility or guarantee that a listing is open.

For the prepared user study, open `pilot.html` on the preview. It records coded, consented observations on the facilitator's device, with a user-controlled JSON download and restore. The file is not encrypted and includes anything typed; do not record names, contact details or sensitive information. This is a research aid, not evidence that any session has occurred.

## Run locally

Install Node.js 24 or later; there are no runtime packages or service accounts.

```sh
npm test
npm run build
npm run serve
```

Open `http://127.0.0.1:4173`. With no successful source collection the catalogue is intentionally empty. `dist/` is a disposable static build; `var/` contains the SQLite collection database and is excluded from Git. The browser loads a compact search index, then requests the relevant public notice details only when an opportunity is opened. Preferences, saved items, assessments and notes stay in that browser; clearing browser storage can erase them. No profile or notes are sent to the source or included in the public catalogue.

Use **Back up or restore your list** to download a JSON copy of saved opportunities, private notes, self-assessments and change-tracking baselines. The file is not encrypted; store it privately. Restore adds entries missing from the current browser and leaves existing entries unchanged. The backup does not include search preferences or the source catalogue. It cannot restore data if no backup was saved, and it does not synchronize devices. Backups are limited to 2,000 entries and 5 MiB.

Use one tab when editing a list. If another tab's changes are detected, the page stops saving that list and asks you to copy unsaved text before reloading. It also refuses to overwrite a list it cannot read. The check is not an atomic lock, cannot coordinate older versions of the app or simultaneously racing writes, and is not a replacement for a private backup.

## Collect from the candidate source

```sh
npm run collect:nyc
npm run build
```

This makes bounded HTTPS requests to the official dataset and requires network access. The job is not scheduled automatically, and there are no push notifications. It records source and observation dates separately and accepts only a complete, version-stable external-posting snapshot. It withholds references with conflicting source records, rejects a snapshot with no unambiguous records, and rejects a drop greater than 50% from a previous set of 20 or more postings, preserving the accepted data on failures. Investigate an exceptional drop first; `node src/cli.mjs collect-nyc --allow-large-drop` explicitly accepts a nonempty large drop after investigation. Source retention is an observation rather than proof a job is open or closed. The complete text of four collected fields is fingerprinted for change tracking, while only bounded excerpts are stored for display. Older baselines may not detect changes beyond those excerpts, and other source fields are not tracked. The original source remains the final reference. The source's own update cadence and data quality remain limits.

## Validate successive catalogue updates

To build an isolated candidate from a fresh source observation, preserving earlier accepted history:

```sh
npm run refresh:nyc
```

The command creates a separate SQLite database and static site under `var/refresh/generations/`. It validates the source, database, record count and every content-addressed detail before atomically replacing `var/refresh/current.json`. A failed collection, reconciliation or build leaves the previous current generation in place. After the first success, each refresh uses SQLite's online backup API to copy the previous database, so evidence and change history carry forward. To start from an existing accepted database on the first run, use `npm run refresh:nyc -- --bootstrap var/globalgov.sqlite`; bootstrap is refused once a current generation exists. This only imports the new rebuild's database, not the legacy product database.

The command prints the accepted generation's `site` directory. To review it locally, pass that path to `npm run serve -- <site-directory>`. Serve only the `site` subdirectory, never the parent containing the SQLite file. The generation pointer is local; it does not update a hosted website. No scheduler or publication is configured. Keep old generations and make independent, tested backups before using this as a recovery system. A crash can leave `refresh.lock` behind: verify that no refresh is running before removing the lock and retrying. Keep sufficient disk space for several full generations; automatic retention is not configured.

## Export and restore an accepted catalogue

To make a portable copy of the accepted public catalogue and its observation history, use a new destination directory:

```sh
npm run checkpoint -- export var/refresh var/checkpoints/nyc-2026-12-01
```

Move the entire checkpoint directory to a protected, separate location using an approved backup method. The export checks the current site, creates an online SQLite backup and records its SHA-256 hash and source observation in a manifest. It refuses to replace an existing checkpoint and shares the refresh lock. The checkpoint contains public-source records and operational history, not people's browser-only lists, notes, assessments or preferences. Browser lists require the separate user-initiated backup described above.

To rehearse recovery into a **new, empty** state directory:

```sh
npm run checkpoint -- restore var/recovery-test var/checkpoints/nyc-2026-12-01
```

Pass the `site` path printed by the restore command to `npm run serve --` to inspect it. Restore verifies the copied database hash, SQLite integrity, source observation and record counts; rebuilds the site; verifies every detail; and only then creates the local current-generation pointer. It refuses to replace existing state. A checksum detects accidental corruption but does not authenticate who created a checkpoint; accept backups only from a trusted location. A checkpoint database is limited to 256 MiB. Incomplete exports or corrupted files must be investigated rather than bypassed.

This is a recovery and handoff mechanism, not an off-host backup service. It does not schedule collections, transfer files, update the hosted preview, synchronize browser data, or prove a backup can be recovered on a different provider. Schedule, retention, protected storage and periodic independent restore drills still need an operational home and verification.

## Prepare a safe refresh candidate

The candidate cycle starts from a verified checkpoint, collects a new source observation, builds a site, exports a fresh checkpoint and rehearses a restore. It creates a new directory and never publishes to the hosted preview:

```sh
npm run prepare:refresh -- --previous var/checkpoints/nyc-2026-12-01 var/candidates/cycle-1
```

If a newer observation was collected independently, its **latest** observation can be replayed onto an older trusted checkpoint while preserving the older checkpoint's history:

```sh
npm run replay:checkpoint -- var/checkpoints/previous var/checkpoints/new-observation var/candidates/replayed
```

Both inputs must be trusted: checksums detect corruption but do not identify who created a checkpoint. Replay restores and validates the observation, verifies its stored fingerprints, applies the normal source-order and drop checks, and restores the resulting candidate. It copies only the newer checkpoint's latest observation, not any intermediate observations in that checkpoint. It never publishes, overwrites either input or changes browser data.

For the first ever observation only, explicitly use `--bootstrap` and a new output directory. A failure removes the incomplete candidate and leaves the previous checkpoint untouched. The candidate contains public source data only, and the printed `site` and `checkpoint` paths must be transferred by an approved operation before the ephemeral runner disappears.

The default branch has a narrowly scoped `.github/workflows/rebuild-refresh.yml` bootstrap that checks out rebuild commit `b509915f3146f9b9dbc441658c0da8aed369b2c6`. Scheduled collection is explicitly disabled. A staging publication rehearsal is possible only when explicitly selected on a manual run; it uses a separate GitHub environment and runner, which must be protected and configured with a scoped credential and account variable before use. A first manual candidate must specify a trusted `globalgov-seed-history` artifact run ID and the database's SHA-256 obtained independently from that trusted checkpoint; an unpinned or missing seed fails instead of silently resetting history. Subsequent runs use the latest accepted workflow checkpoint and reject a replacement seed. A checksum detects corruption but does not establish the seed's origin, and the artifact must still be available. On 2 December 2026, two manual candidates succeeded without publication. A later continuation restored the accepted checkpoint but timed out during source collection and produced no replacement.

The separate draft workflow describes a possible daily refresh with a 32 MiB database limit and seven-day checkpoint artifact. It differs from the bootstrap on `main`; reconciling this branch must preserve the default-branch safeguards and must not activate collection or publication implicitly. Before activation, assess shared-account artifact costs, verify independent recurring retention, and rehearse the entire staging publication and rollback. The publisher requires a protected, narrowly scoped token, and its last-observed deployment check is not an atomic lock against other writers. A short-lived CI artifact is not a durable backup.

## Prepare an isolated hosted preview

After building a verified, nonempty source snapshot, package the static files for an isolated Worker preview:

```sh
node scripts/build-preview-worker.mjs dist /absolute/path/to/preview-output
```

For a snapshot with many similar records, add `--text-assets` to create a text-module package that can compress more efficiently as a whole. Both formats use the same validated data and preview restrictions; check the actual uploaded size and hosting limits before deployment.

The generated Worker serves a clearly labelled snapshot and has no database or secret bindings. The packaging command itself does not publish anything. A Cloudflare Preview belongs to the canonical staging Worker and does not replace its deployed version or enable automatic source updates. Follow the release and isolation checks in the architecture document before a preview or any production cutover.

## Backup and migration

This new database is independent of the old application. No old user records, secrets, public data, API identifiers, or hosting resources are modified or migrated. A source-code replacement does not constitute a compatible cutover; plan and test any migration explicitly. SQLite is in WAL mode: use the checkpoint command, SQLite's online backup facility or `VACUUM INTO` rather than copying a live database file alone, store a protected off-host backup, and test restoration before relying on it. Independent, restore-tested archives of both successful main-branch checkpoints were retained. A separate daily check is configured to retain newly accepted public-data checkpoints; its initial check found none before those runs, and its retention of a future checkpoint has not yet been verified. Browser-local notes are not part of those checkpoints.

Production release remains blocked until official source access, source permissions, live acquisition and complete reconciliation, mobile and desktop accessibility, security, data isolation, staging, backup/restore and rollback are verified. The Git history and existing infrastructure are recovery references. Do not deploy or remove hosted data as part of this rebuild.
