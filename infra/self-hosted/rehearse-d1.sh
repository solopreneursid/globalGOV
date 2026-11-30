#!/usr/bin/env bash
# One-shot LOCAL migration rehearsal. Never run on remote Docker or public CI with real data.
set -Eeuo pipefail
umask 077
set +x
die(){ printf '%s\n' "$1" >&2; exit 1; }
[[ $# == 4 ]] || die "Usage: bash infra/self-hosted/rehearse-d1.sh PRIMARY.sql UK.sql NEW_OUTPUT_DIRECTORY NEW_KEY_FILE"
[[ $(id -u) != 0 ]] || die "Run as your ordinary Linux user, not root."
for cmd in docker openssl realpath stat mktemp jq git; do command -v "$cmd" >/dev/null || die "Required command missing: $cmd"; done
repo=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
[[ -z ${DOCKER_CONTEXT:-} ]] || die "Unset DOCKER_CONTEXT; use local Docker."
[[ -z ${DOCKER_HOST:-} || ${DOCKER_HOST} == unix:///* ]] || die "Remote Docker is not permitted."
endpoint=$(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}')
[[ $endpoint == unix:///* ]] || die "Local Unix-socket Docker required."
for f in "$1" "$2"; do
 [[ -f $f && ! -L $f && $(stat -c %u "$f") == "$(id -u)" ]] || die "Both input exports must be regular files owned by you."
 mode=$(stat -c %a "$f"); (( (8#$mode & 077) == 0 )) || die "Run chmod 600 on both exports first."
 [[ $(stat -c %s "$f") -le 67108864 ]] || die "Input exceeds 64 MiB rehearsal limit."
done
primary=$(realpath "$1"); uk=$(realpath "$2")
[[ $primary != "$uk" ]] || die "Separate primary and UK exports required."
out=$(realpath -m "$3"); key=$(realpath -m "$4")
for path in "$primary" "$uk" "$out" "$key"; do
 [[ $path != "$repo" && $path != "$repo/"* ]] || die "Keep all exports, output and keys outside the repository."
done
[[ $key != "$out" && $key != "$out/"* ]] || die "Keep encryption key separate from backup directory."
[[ ! -e $out && ! -L $3 && ! -e $key && ! -L $4 ]] || die "Output directory and key file must not exist."
[[ -d $(dirname "$out") && -d $(dirname "$key") ]] || die "Output and key parent directories must already exist."
mkdir -m 700 "$out"
( set -o noclobber; openssl rand -hex 32 > "$key" )
chmod 600 "$key"
scratch=$(mktemp -d)
project="globalgov-rehearsal-$(openssl rand -hex 8)"
stage=setup
started=false
cleanup(){
 rc=$?
 trap - EXIT
 if [[ $started == true ]]; then
   if ! "${dc[@]}" down --volumes --remove-orphans >/dev/null 2>&1; then
     printf 'Cleanup failed for isolated project %s; remove it locally.\n' "$project" >&2
     rc=1
   fi
 fi
 rm -rf -- "$scratch"
 unset GLOBALGOV_BACKUP_KEY_HEX GG_REHEARSAL_ADMIN_PASSWORD GG_REHEARSAL_APP_PASSWORD GG_REHEARSAL_BACKUP_PASSWORD GG_REHEARSAL_RESTORE_PASSWORD
 if (( rc != 0 )); then printf 'Rehearsal blocked at %s. Original exports and any completed encrypted backups retained. No cutover.\n' "$stage" >&2; fi
 exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
export GG_REHEARSAL_ADMIN_PASSWORD=$(openssl rand -hex 32)
export GG_REHEARSAL_APP_PASSWORD=$(openssl rand -hex 32)
export GG_REHEARSAL_BACKUP_PASSWORD=$(openssl rand -hex 32)
export GG_REHEARSAL_RESTORE_PASSWORD=$(openssl rand -hex 32)
export GLOBALGOV_BACKUP_KEY_HEX=$(cat "$key")
dc=(docker compose --env-file /dev/null -f "$repo/infra/self-hosted/rehearsal.compose.yaml" -p "$project")
cp -- "$primary" "$scratch/primary.sql"; cp -- "$uk" "$scratch/uk.sql"
chmod 600 "$scratch/"*.sql
run(){ "${dc[@]}" run --rm --no-deps -T --user "$(id -u):$(id -g)" -v "$scratch:/rehearsal" -e GLOBALGOV_BACKUP_KEY_HEX migrate "$@" 2>"$scratch/private-error.log"; }
stage=build
"${dc[@]}" build migrate >"$scratch/build.log" 2>&1
started=true
stage=database
"${dc[@]}" up -d --wait postgres >"$scratch/start.log" 2>&1
run node self-hosted-migrate.mjs >"$scratch/schema.json"
jq -e '.status=="ok" and .roleGrants.status=="applied"' "$scratch/schema.json" >/dev/null
for profile in primary uk; do
 suffix=""; tables=12; [[ $profile == primary ]] || { suffix=-uk; tables=4; }
 stage="$profile-encrypt"
 run node d1-export-backup.mjs "encrypt$suffix" "/rehearsal/$profile.sql" "/rehearsal/$profile.enc" >"$scratch/$profile-encrypt.json"
 run node d1-export-backup.mjs "verify$suffix" "/rehearsal/$profile.enc" >"$scratch/$profile-verify.json"
 jq -e -s '.[0]==.[1] and .[0].integrity=="ok"' "$scratch/$profile-encrypt.json" "$scratch/$profile-verify.json" >/dev/null
 cp -- "$scratch/$profile.enc" "$out/$profile.enc"
 stage="$profile-plan"
 run node postgres-import.mjs "plan$suffix" "/rehearsal/$profile.enc" >"$scratch/$profile-plan.json"
 jq -e --argjson n "$tables" '.state=="planned" and .tableCount==$n and .writesPerformed==false and .schemaCompatible==true' "$scratch/$profile-plan.json" >/dev/null
 stage="$profile-apply"
 run env GLOBALGOV_IMPORT_ALLOW_WRITE=true GLOBALGOV_IMPORT_CONFIRM_DATABASE=globalgov_rehearsal node postgres-import.mjs "apply$suffix" "/rehearsal/$profile.enc" >"$scratch/$profile-apply.json"
 jq -e --argjson n "$tables" '.state=="verified" and .tableCount==$n and .sourceIntegrity=="ok" and .writesPerformed==true' "$scratch/$profile-apply.json" >/dev/null
 jq -e -s '.[0].counts==.[1].counts and .[0].checksums==.[1].checksums and .[1].counts==.[1].sourceCounts' "$scratch/$profile-plan.json" "$scratch/$profile-apply.json" >/dev/null
done
stage=isolation
"${dc[@]}" exec -T postgres psql -U rehearsal_admin -d globalgov_rehearsal -v ON_ERROR_STOP=1 -Atc "SELECT NOT has_schema_privilege('rehearsal_app','uk_archive','USAGE') AND has_schema_privilege('rehearsal_backup','uk_archive','USAGE')" 2>"$scratch/private-error.log" | grep -qx t
stage=report
jq -n --slurpfile p "$scratch/primary-apply.json" --slurpfile u "$scratch/uk-apply.json" --slurpfile pe "$scratch/primary-verify.json" --slurpfile ue "$scratch/uk-verify.json" '{state:"verified",inputProvenance:"owner_supplied_not_attested",publicationAuthorized:false,cutoverAuthorized:false,ukArchiveIsolated:true,primary:{tables:$p[0].tableCount,rows:$p[0].totalRows,counts:$p[0].counts,checksums:$p[0].checksums,exportSha256:$pe[0].sqlSha256,encryptedSha256:$pe[0].encryptedSha256},uk:{tables:$u[0].tableCount,rows:$u[0].totalRows,counts:$u[0].counts,checksums:$u[0].checksums,exportSha256:$ue[0].sqlSha256,encryptedSha256:$ue[0].encryptedSha256}}' >"$out/verification.json"
# Keep the private checksums and counts local. Print only the status and aggregate totals.
jq '{state,primaryTables:.primary.tables,primaryRows:.primary.rows,ukTables:.uk.tables,ukRows:.uk.rows,ukArchiveIsolated,cutoverAuthorized}' "$out/verification.json"
