#!/usr/bin/env bash
set -Eeuo pipefail
set +x
umask 077
die(){ printf '%s\n' "$1" >&2; exit 1; }
[[ $# == 1 && $1 == --confirm-quiet-window ]] || die "Usage: bash infra/self-hosted/acquire-and-rehearse.sh --confirm-quiet-window"
[[ -z ${CI:-} && -z ${GITHUB_ACTIONS:-} && $(id -u) != 0 && -t 0 ]] || die "Use your trusted local Linux computer, not CI or root."
for cmd in node docker openssl realpath stat mktemp jq git sha256sum; do command -v "$cmd" >/dev/null || die "Missing prerequisite: $cmd"; done
node -e 'if(Number(process.versions.node.split(".")[0])<26)process.exit(1)' || die "Node.js 26 or later required."
[[ -z ${DOCKER_CONTEXT:-} ]] || die "Unset DOCKER_CONTEXT."
[[ -z ${DOCKER_HOST:-} || ${DOCKER_HOST} == unix:///* ]] || die "Remote Docker is not permitted."
[[ $(docker context inspect "$(docker context show)" --format '{{.Endpoints.docker.Host}}') == unix:///* ]] || die "Local Docker required."
docker info --format '{{.ServerVersion}}' >/dev/null
docker compose version >/dev/null
repo=$(git -C "$(dirname "${BASH_SOURCE[0]}")" rev-parse --show-toplevel)
private="$HOME/globalgov-private"
[[ ! -L $private ]] || die "Private storage must not be a symlink."
mkdir -p -m 700 "$private"
[[ $(stat -c %u "$private") == "$(id -u)" && $(stat -c %a "$private") == 700 ]] || die "Private storage must be owned by you and mode 700."
private=$(realpath "$private")
[[ $private != "$repo" && $private != "$repo/"* ]] || die "Private storage must be outside Git."
run="$private/rehearsal-$(date -u +%Y%m%dT%H%M%SZ)-$(openssl rand -hex 4)"
mkdir -m 700 "$run"
printf 'Full D1 exports temporarily block database queries. Continue only during a quiet period.\n'
read -r -p 'Type EXPORT to continue: ' approval
[[ $approval == EXPORT ]] || die "Cancelled; no export started."
read -rs -p 'Cloudflare D1 export token (not displayed): ' CLOUDFLARE_D1_EXPORT_TOKEN
printf '\n'
export CLOUDFLARE_D1_EXPORT_TOKEN
trap 'unset CLOUDFLARE_D1_EXPORT_TOKEN' EXIT
node "$repo/apps/govexam-radar/d1-acquire-export.mjs" --confirm-quiet-window "$run/acquired"
unset CLOUDFLARE_D1_EXPORT_TOKEN
bash "$repo/infra/self-hosted/rehearse-d1.sh" "$run/acquired/primary.sql" "$run/acquired/uk.sql" "$run/rehearsed" "$private/$(basename "$run").key" "$run/acquired/acquisition.json"
printf 'Private verification report: %s/rehearsed/verification.json\n' "$run"
