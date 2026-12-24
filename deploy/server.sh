#!/usr/bin/env bash
# What the workflows do to the production server over SSH: deploy/server.sh deploy <image tag> | stop | start
#
# Runs on GitHub's machine, signed in to AWS as the deploy role, with DEPLOY_SSH_KEY set. `deploy` also needs every name
# in .env.example (blank where unused), and writes them to the server's .env. The workflow logs are public: nothing here
# prints a setting. Practised by test/server.sh.
set -euo pipefail
umask 077

HERE=$(cd "$(dirname "$0")" && pwd)
INSTANCE=ga-hunts
# A new server needs a few minutes for bootstrap.sh.
READY_SECONDS=${READY_SECONDS:-900}

die() {
  echo "server: $*" >&2
  exit 1
}

KEYS=$(mktemp -d)
trap 'rm -rf "$KEYS"' EXIT
printf '%s\n' "${DEPLOY_SSH_KEY:?}" >"$KEYS/id"

# Asked again on every try: a rebuilt server has a new host key, and AWS learns it some time after the start. Only the
# keys are asked for, because the full answer also holds a login.
find_server() {
  local keys
  ADDRESS=$(aws lightsail get-instance --instance-name "$INSTANCE" \
    --query instance.publicIpAddress --output text 2>"$KEYS/error") || return 1
  keys=$(aws lightsail get-instance-access-details --instance-name "$INSTANCE" --protocol ssh \
    --query 'accessDetails.hostKeys[].[algorithm,publicKey]' --output text 2>"$KEYS/error") || return 1
  awk -v name="$INSTANCE" '$2 ~ /^AAAA/ { print name, $1, $2 }' <<<"$keys" >"$KEYS/known_hosts"
  [[ -s $KEYS/known_hosts ]] || { echo 'AWS has no SSH host key for it yet' >"$KEYS/error"; return 1; }
}

on_server() {
  ssh -F /dev/null -i "$KEYS/id" -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10 \
    -o ServerAliveInterval=15 -o StrictHostKeyChecking=yes -o HostKeyAlias="$INSTANCE" \
    -o UserKnownHostsFile="$KEYS/known_hosts" "deploy@$ADDRESS" "$@"
}

wait_until_ready() {
  local answer until=$((SECONDS + READY_SECONDS))
  while :; do
    answer=''
    if find_server; then
      answer=$(on_server 'if test -e /opt/ga-hunts/.ready; then echo ready
        elif cloud-init status | grep -qE "done|error|degraded"; then echo failed
        else echo busy; fi' 2>"$KEYS/error") || answer=''
    fi
    case $answer in
      ready) return ;;
      failed) die 'its set-up failed: see /var/log/cloud-init-output.log on the server' ;;
    esac
    ((SECONDS < until)) || die "the server isn't ready: $(tail -n 1 "$KEYS/error")"
    # Not faster: fail2ban shuts out an address after 5 failed sign-ins, and a new server has no deploy user at first.
    sleep "${READY_PAUSE:-30}"
  done
}

# The server's .env, from the names in .env.example. In single quotes, so Compose takes every other character as it is.
write_settings() {
  local name value names required
  names=$(sed -n 's/^\([A-Z_]*\)=.*/\1/p' "$HERE/.env.example" | grep -vx IMAGE_TAG)
  required=$(grep -oE '\$\{[A-Z_]+:\?' "$HERE/compose.yaml" | tr -d '${:?' | sort -u)
  for name in $names; do
    [[ -v $name ]] || die "$name isn't passed on: add it to .github/workflows/deploy.yml"
    value=${!name}
    [[ -n $value ]] || ! grep -qx "$name" <<<"$required" || die "$name is empty: set it on GitHub (infra/terraform/README.md)"
    [[ $value != *[\'\\]* && $value != *$'\n'* ]] || die "$name holds a quote, a backslash or a second line"
    printf "%s='%s'\n" "$name" "$value"
  done
}

deploy() {
  local tag=$1
  [[ $tag =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]] || die 'usage: server.sh deploy <image tag>'
  write_settings >"$KEYS/settings"
  wait_until_ready

  tar -C "$HERE" -c compose.yaml caddy litestream.yml deploy.sh restore.sh | on_server 'tar -C /opt/ga-hunts -x'
  # deploy.sh keeps the running release's tag in the same file.
  on_server 'cd /opt/ga-hunts && install -m 600 /dev/null .env.next &&
    { cat; grep "^IMAGE_TAG=" .env 2>/dev/null || true; } >.env.next && mv .env.next .env' <"$KEYS/settings"

  # In a session of its own: a connection lost halfway must not stop it between a migration and its health check.
  # shellcheck disable=SC2016
  on_server 'cd /opt/ga-hunts && : >deploy.log &&
    { setsid nohup ./deploy.sh '"$tag"' >>deploy.log 2>&1 </dev/null & } &&
    pid=$! && tail -n +1 -f --pid="$pid" deploy.log && wait "$pid"'
}

# on_site <commands>: in the site's folder, if the server has a site at all.
on_site() {
  if ! find_server; then
    grep -q NotFoundException "$KEYS/error" || die "can't reach the server: $(tail -n 1 "$KEYS/error")"
    echo 'server: there is no server yet'
    return
  fi
  on_server "cd /opt/ga-hunts 2>/dev/null && test -e compose.yaml && test -e .env || { echo 'server: no site on it'; exit 0; }
    $1"
}

# The lock: a deploy that outlived its connection would start the app again. Then the app and the visit counter first, so
# that Litestream copies their last writes. Compose is content however a container ended, but Litestream ends with an
# error when its last copy failed, and then the server must not be deleted.
# shellcheck disable=SC2016
STOP='exec 9>.deploy.lock
  flock -w 600 9 || { echo "server: a deploy is still running" >&2; exit 1; }
  docker compose stop app || exit 1
  docker compose stop stats || true
  docker compose stop litestream || exit 1
  id=$(docker compose ps --all --quiet litestream)
  test "$(docker inspect --format "{{.State.ExitCode}}" "$id")" = 0 ||
    { echo "server: the last changes did not reach S3" >&2; exit 1; }'

case ${1:-} in
  deploy) deploy "${2:-}" ;;
  stop) on_site "$STOP" ;;
  # Undoes `stop` on the same server.
  start) on_site 'docker compose start litestream && docker compose start app && { docker compose start stats || true; }' ;;
  *) die 'usage: server.sh deploy <image tag> | stop | start' ;;
esac
