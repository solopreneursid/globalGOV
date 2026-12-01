# Actual D1 export rehearsal (local, temporary)

Use the canonical database `hqventures-govradar-community` and separately preserved UK database `govradar-uk-candidate-preview`. Cloudflare documents that a running export blocks other requests: choose a quiet period. Do not initiate exports through public CI or share SQL, tokens, signed URLs or keys in chat.

From a trusted Linux computer with local Docker Compose, Git, jq, openssl, Node/npm and authenticated Wrangler, make two independent full exports outside the repository:

```bash
umask 077
mkdir -p "$HOME/globalgov-private"
chmod 700 "$HOME/globalgov-private"
cd "$HOME/globalgov-private"
npx --yes wrangler@4.79.0 d1 export hqventures-govradar-community --remote --output primary.sql
npx --yes wrangler@4.79.0 d1 export govradar-uk-candidate-preview --remote --output uk.sql
chmod 600 primary.sql uk.sql
```

Confirm the Cloudflare account and database names before exporting; the expected UUIDs are b1f499a6-283b-47e8-8cd7-ef2b5f7245bc and c5e0b548-528c-4698-a172-a527abf68e27. Export only once per database; never use a destructive import command on D1. From the checked-out globalGOV repository run:

```bash
bash infra/self-hosted/rehearse-d1.sh "$HOME/globalgov-private/primary.sql" "$HOME/globalgov-private/uk.sql" "$HOME/globalgov-private/rehearsed" "$HOME/globalgov-private/rehearsal.key"
```

The wrapper creates a unique Docker project, an internal-only database, and a disposable PostgreSQL volume. It checks both SQL exports, encrypts and reads them back, compares plan and imported counts/checksums, verifies UK schema isolation, and removes the temporary database even on failure. It never starts an application, scheduler, or public port. The report and encrypted exports stay private; preserve the encryption key in separate protected storage. Do not put raw SQL or the key into Git or cloud-synced folders. The script refuses remote Docker and repository-local files. A trusted local machine is needed for the duration of the rehearsal only.

A passing fixture workflow is not actual export verification. Owner-supplied SQL provenance is not cryptographically attested by this tool. The local report proves restoration of the supplied bytes, not that they are the latest live data. Full source export hashes and timestamps must be recorded at acquisition. Compare the report with the same export, not a subsequently changing live count. This does not authorize cutover, migration of local documents, browser storage or unrelated systems.

Live aggregate preflight, 2026-11-30: canonical 12 application tables, 7,000 records (5,663 recruitment records); UK four tables, 4,722 records (4,355 recruitment records). No missing jurisdiction values, invalid hash lengths or invalid notice states observed; no D1 writes. Counts can change.

## Optional direct acquisition (no Wrangler installation)

On a trusted local computer, use Node.js 26 and a Cloudflare token scoped to D1 export access in the correct account. Run only in a quiet period. The token is entered silently into your local shell; never paste it into chat. The script independently checks both database IDs and names, polls the export without restarting it, downloads from a Cloudflare R2 signed URL without sending the API token to it, bounds each export to 64 MiB, and records private SHA-256 and acquisition timestamps.

```bash
umask 077
mkdir -p "$HOME/globalgov-private"
chmod 700 "$HOME/globalgov-private"
read -rs -p 'D1 export token: ' CLOUDFLARE_D1_EXPORT_TOKEN; printf '\n'
export CLOUDFLARE_D1_EXPORT_TOKEN
node apps/govexam-radar/d1-acquire-export.mjs --confirm-quiet-window "$HOME/globalgov-private/acquired"
unset CLOUDFLARE_D1_EXPORT_TOKEN
bash infra/self-hosted/rehearse-d1.sh "$HOME/globalgov-private/acquired/primary.sql" "$HOME/globalgov-private/acquired/uk.sql" "$HOME/globalgov-private/rehearsed" "$HOME/globalgov-private/rehearsal.key"
```

The acquisition directory must not already exist. If the API returns a different signed-download host, use the authenticated Wrangler procedure above; the helper intentionally fails closed rather than accepting arbitrary destinations. Direct acquisition is fixture-tested; the actual export is not executed by CI. Keep acquisition.json private with the encrypted evidence. Compare its two SHA-256 values with verification.json before accepting the result.

## Single-command local workflow

Run on a trusted local Linux computer with Node.js 26+, Docker Compose, jq, Git and openssl:

```bash
bash infra/self-hosted/acquire-and-rehearse.sh --confirm-quiet-window
```

The command checks local Docker availability, asks for confirmation of the quiet period and requests a scoped Cloudflare token privately in the terminal. It automatically acquires both exports, verifies their source identifiers, sizes and checksums against the copied SQL and restored SQL, preserves historical identity sequence values and generates a private verification report. The acquisition manifest is local evidence rather than a cryptographic Cloudflare attestation. No permanent server or public port is started. Original SQL stays in a private directory; retain or remove it under your own backup policy. The direct export helper has mock API tests only; if it rejects the signed URL host, use the Wrangler procedure above.
