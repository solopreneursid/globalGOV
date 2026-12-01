# globalGOV

A fresh start for an independent public-sector career intelligence platform. The goal is to help people discover opportunities, understand publicly available requirements and take the next step through official channels. See [the architecture](docs/ARCHITECTURE.md), [source registry](docs/SOURCES.md), and [market validation protocol](docs/VALIDATION.md).

This branch replaces the former application source. It is an early, limited implementation, not a complete global service. The proposed initial source is the NYC Jobs public dataset; no live dataset, production deployment, market priority or user outcome is claimed until independently verified. Search, date display, source evidence, observed dataset changes, user-entered requirements checks and a private browser-only application list are implemented. No private application status is retrieved from government sites. Nothing here guarantees eligibility or that a listing is open.

## Run locally

Install Node.js 24 or later; there are no runtime packages or service accounts.

```sh
npm test
npm run build
npm run serve
```

Open `http://127.0.0.1:4173`. With no successful source collection the catalogue is intentionally empty. `dist/` is a disposable static build; `var/` contains the SQLite collection database and is excluded from Git. The app makes no calls to the source from the user's browser and stores personal notes only in that browser. Clearing browser storage can erase those notes.

## Collect from the candidate source

```sh
npm run collect:nyc
npm run build
```

This makes bounded HTTPS requests to the official dataset and requires network access. The job is not scheduled automatically. It records source and observation dates separately and accepts only a complete, version-stable external-posting snapshot. It withholds references with conflicting source records, rejects a snapshot with no unambiguous records, and rejects a drop greater than 50% from a previous set of 20 or more postings, preserving the accepted data on failures. Investigate an exceptional drop first; `node src/cli.mjs collect-nyc --allow-large-drop` explicitly accepts a nonempty large drop after investigation. Source retention is an observation rather than proof a job is open or closed. The source's own update cadence and data quality remain limits.

## Backup and migration

This new database is independent of the old application. No old user records, secrets, public data, API identifiers, or hosting resources are modified or migrated. A source-code replacement does not constitute a compatible cutover; plan and test any migration explicitly. SQLite is in WAL mode: use SQLite's online backup facility or `VACUUM INTO` rather than copying a live database file alone, store a protected off-host backup, and test restoration before relying on it. No backup job is configured.

Production release remains blocked until official source access, source permissions, live acquisition and complete reconciliation, mobile and desktop accessibility, security, data isolation, staging, backup/restore and rollback are verified. The Git history and existing infrastructure are recovery references. Do not deploy or remove hosted data as part of this rebuild.
