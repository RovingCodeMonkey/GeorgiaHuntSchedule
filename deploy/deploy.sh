#!/usr/bin/env bash
# Puts a release on the server: /opt/ga-hunts/deploy.sh <image tag>
#
# On a running server: takes a copy of the database to S3 and migrates it if the release needs that, replaces the app,
# and puts the previous release back if the new one isn't healthy within a minute. Migrations are never undone: the
# previous release works on the new schema (section 4 of docs/plans/2026-12-aws-deployment.md).
# On a new server: starts everything, restoring the database first.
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
# Litestream reads it as another user.
chmod a+r litestream.yml

# Every command below is about the new release unless it says otherwise. This wins over the line in .env.
export IMAGE_TAG=$TAG

[[ ! -e .blocked ]] || die "$(cat .blocked)"

# The last release that was healthy. A first start that took too long left no .release, but the server isn't new.
PREVIOUS=$(cat .release 2>/dev/null || true)
if [[ -z $PREVIOUS ]] && docker compose exec -T app test -f /data/hunts.db 2>/dev/null; then
  PREVIOUS=$(docker inspect --format '{{.Config.Image}}' "$(docker compose ps -q app)")
  PREVIOUS=${PREVIOUS##*:}
fi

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

load_caddyfile() {
  # Caddy may have been replaced a moment ago, and not listen yet.
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile && return 0
    sleep 1
  done
  return 1
}

in_new_app() {
  docker compose run --rm --no-deps -T app "$@"
}

# The visit counter never fails a deploy: the site runs well without it. Not --wait at once: the one-shot steps before it
# end, and Compose would call that a failure.
start_stats() {
  docker compose up -d stats && docker compose up -d --no-deps --wait --wait-timeout 120 stats ||
    echo "::warning::the site is fine, but the visit counter isn't running (docker compose logs stats restore-stats)"
}

if [[ -z $PREVIOUS ]]; then
  echo "deploy: new server, starting $TAG"
  write_tag "$TAG"
  docker compose up -d caddy # and everything it needs, which is all but the visit counter
  # The first start ever builds the database, and Caddy has to get its certificate.
  healthy "$TAG" 300 || die "$TAG isn't healthy; see: docker compose logs"
  echo "$TAG" >.release
  start_stats
  exit
fi

write_tag "$PREVIOUS"
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile ||
  die "Caddy refuses the new Caddyfile (or isn't running); nothing changed"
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
    if ! in_new_app node dist/cli/migrate.js; then
      # Foreign keys are checked after the migrations are kept, so a failure there leaves nothing pending. Trying again
      # would then put the release on a damaged database: a person has to look first.
      if in_new_app node dist/cli/migrate.js --check; then
        echo "a migration of $TAG damaged the database: \"restore.sh $snapshot\" puts it back; docs/ops/runbook.md has the rest" >.blocked
        die "$(cat .blocked) ($PREVIOUS is still running)"
      fi
      die "the migration failed; $PREVIOUS is still running, nothing changed"
    fi
    ;;
  *) die "could not check for migrations; $PREVIOUS is still running, nothing changed" ;;
esac

if ! swap "$TAG"; then
  # Not printed: deploys run from GitHub, where anyone can read the output, and a log can name people.
  docker compose logs --no-log-prefix --tail 500 app >failed-release.log 2>&1 || true
  swap "$PREVIOUS" || die "$TAG failed AND $PREVIOUS isn't healthy either: the site is down"
  die "$TAG failed; $PREVIOUS is back (why: failed-release.log on the server)"
fi
echo "$TAG" >.release
write_tag "$TAG"

# Disk space: keep this release, the one before, and one more.
images=$(docker compose config --images | grep ":$TAG\$" | head -n 1)
docker image ls "${images%:*}" --format '{{.CreatedAt}} {{.Tag}}' | sort -r | awk '{ print $NF }' |
  { grep -vxF -e "$TAG" -e "$PREVIOUS" || true; } | tail -n +2 |
  while read -r old; do docker image rm "${images%:*}:$old" || true; done

# A new key or version of Litestream, or a new litestream.yml, which Compose doesn't notice. It goes on running otherwise.
again=()
docker compose exec -T litestream cat /etc/litestream.yml | cmp --silent - litestream.yml || again=(--force-recreate)
docker compose up -d --no-deps "${again[@]}" litestream ||
  die "$TAG is running, but Litestream isn't: changes are not copied to S3"
# Lists the copy in S3, so it needs a running Litestream and a key that works.
sleep 3
docker compose exec -T litestream litestream ltx /data/hunts.db >/dev/null ||
  die "$TAG is running, but Litestream can't reach S3: changes are not copied (docker compose logs litestream)"

# Caddy's own changes: its image or settings (compose.yaml, SITE_HOST), then its Caddyfile. A new address needs a certificate.
docker compose up -d --no-deps caddy
load_caddyfile || die "$TAG is running, but Caddy didn't take its Caddyfile"
healthy "$TAG" 120 || die "$TAG is running, but the site doesn't answer through Caddy"
start_stats
echo "deploy: $TAG is running"
