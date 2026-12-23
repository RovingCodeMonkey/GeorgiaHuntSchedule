#!/usr/bin/env bash
# Puts a release on the server: /opt/ga-hunts/deploy.sh <image tag>
#
# On a running server: takes a copy of the database to S3 and migrates it if the release needs that, replaces the app,
# and puts the previous release back if the new one isn't healthy within a minute. Migrations are never undone: the
# previous release works on the new schema (section 4 of docs/plans/2026-12-aws-deployment.md).
# On a new server (no .release file): starts everything, restoring the database first.
# Exits with an error whenever the asked-for release isn't the one running well at the end.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

die() {
  echo "deploy: $*" >&2
  exit 1
}

TAG=${1:-}
[[ $TAG =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die 'usage: deploy.sh <image tag>'
exec 9>.deploy.lock
flock -n 9 || die 'another deploy is running'
# The last release that was healthy.
PREVIOUS=$(cat .release 2>/dev/null || true)

# Every command below is about the new release unless it says otherwise. This wins over the line in .env.
export IMAGE_TAG=$TAG

# Keeps .env naming the release that runs, for `docker compose` by hand and after .env is written again.
write_tag() {
  { grep -v '^IMAGE_TAG=' .env || true; echo "IMAGE_TAG=$1"; } >.env.new
  mv .env.new .env
}

# healthy <tag> <seconds>: the site answers on its real name, through Caddy, as that release, with its database.
healthy() {
  local host body until=$((SECONDS + $2))
  host=$(docker compose exec -T caddy printenv SITE_HOST) || return 1
  while ((SECONDS < until)); do
    body=$(curl --silent --max-time 5 --resolve "$host:443:127.0.0.1" "https://$host/health") || body=''
    [[ $body == *'"status":"ok"'* && $body == *"\"version\":\"$1\""* ]] && return 0
    sleep 1
  done
  return 1
}

# --no-deps, or Compose runs the one-shot restore again. Caddy holds requests meanwhile.
swap() {
  IMAGE_TAG=$1 docker compose up -d --no-deps app && healthy "$1" 60
}

in_new_app() {
  docker compose run --rm --no-deps -T app "$@"
}

if [[ -z $PREVIOUS ]]; then
  echo "deploy: new server, starting $TAG"
  write_tag "$TAG"
  docker compose up -d
  # The first start ever builds the database, and Caddy has to get its certificate.
  healthy "$TAG" 300 || die "$TAG isn't healthy; see: docker compose logs"
  echo "$TAG" >.release
  exit
fi

write_tag "$PREVIOUS"
docker compose pull --quiet app

pending=0
in_new_app node dist/cli/migrate.js --check || pending=$?
case $pending in
  0) ;;
  10)
    snapshot="pre-$TAG-$(date -u +%Y%m%dT%H%M%SZ).db"
    in_new_app node dist/cli/backup.js --to "/data/snapshots/$snapshot"
    uploaded=yes
    docker compose run --rm --no-deps -T snapshot-upload "$snapshot" || uploaded=no
    # It holds accounts, so it doesn't stay behind, uploaded or not.
    in_new_app rm -f "/data/snapshots/$snapshot"
    [[ $uploaded == yes ]] || die "could not copy the database to S3; $PREVIOUS is still running, nothing changed"
    in_new_app node dist/cli/migrate.js || die "the migration failed; $PREVIOUS is still running (copy: snapshots/$snapshot)"
    ;;
  *) die "could not check for migrations; $PREVIOUS is still running, nothing changed" ;;
esac

if ! swap "$TAG"; then
  echo "deploy: $TAG isn't healthy, its last lines were:" >&2
  docker compose logs --no-log-prefix --tail 50 app >&2 || true
  swap "$PREVIOUS" || die "$TAG failed AND $PREVIOUS isn't healthy either: the site is down"
  die "$TAG failed; $PREVIOUS is back"
fi
echo "$TAG" >.release
write_tag "$TAG"

# Disk space: keep this release, the one before, and one more.
images=$(docker compose config --images | grep ":$TAG\$" | head -n 1)
docker image ls "${images%:*}" --format '{{.CreatedAt}} {{.Tag}}' | sort -r | awk '{ print $NF }' |
  { grep -vxF -e "$TAG" -e "$PREVIOUS" || true; } | tail -n +2 |
  while read -r old; do docker image rm "${images%:*}:$old" || true; done

# A Caddyfile that came with the release. A bad one is refused, and Caddy carries on with the old one.
docker compose up -d --no-deps caddy
docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile ||
  die "$TAG is running, but its Caddyfile was refused"
echo "deploy: $TAG is running"
