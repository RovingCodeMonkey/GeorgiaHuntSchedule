#!/usr/bin/env bash
# Practises ../server.sh over real SSH, on a machine infra/terraform/box/bootstrap.sh has set up: deploy/test/server.sh
#
# AWS is a stand-in, and so is deploy.sh (stack.sh practises the real one). It writes to /opt/ga-hunts and the deploy
# user's keys, so it only runs on GitHub's throwaway machines.
set -euo pipefail

[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || {
  echo 'This changes the machine it runs on: only for a GitHub-hosted runner.' >&2
  exit 1
}

SOURCE=$(cd "$(dirname "$0")/.." && pwd)
WORK=$(mktemp -d)
cp -r "$SOURCE" "$WORK/deploy"
SERVER=$WORK/deploy/server.sh
BOX=/opt/ga-hunts

expect() { # expect <what> <wanted> <got>
  [[ $3 == "$2" ]] || { echo "$1: wanted '$2', got '$3'" >&2; exit 1; }
  echo "ok: $1"
}

refuses() { # refuses <why, part of the message> <command...>
  local why=$1 said
  shift
  if said=$("$@" 2>&1); then
    echo "should have failed ($why): $*" >&2
    exit 1
  fi
  [[ $said == *"$why"* ]] || { echo "wrong reason, wanted '$why': $said" >&2; exit 1; }
  echo "ok: refused, $why"
}

ssh-keygen -q -t ed25519 -N '' -f "$WORK/key"
sudo tee -a /home/deploy/.ssh/authorized_keys <"$WORK/key.pub" >/dev/null
DEPLOY_SSH_KEY=$(cat "$WORK/key")
export DEPLOY_SSH_KEY READY_SECONDS=5 READY_PAUSE=1

# AWS: this machine, unless HOST_KEYS names another file, or NO_SERVER is set.
mkdir "$WORK/bin"
cat >"$WORK/bin/aws" <<'AWS'
#!/usr/bin/env bash
if [[ -n ${NO_SERVER:-} ]]; then
  echo "An error occurred ($NO_SERVER) when calling the GetInstance operation" >&2
  exit 254
fi
case $2 in
  get-instance) echo 127.0.0.1 ;;
  get-instance-access-details) awk '{ print $1 "\t" $2 }' ${HOST_KEYS:-/etc/ssh/ssh_host_*_key.pub} ;;
esac
AWS
chmod +x "$WORK/bin/aws"
export PATH=$WORK/bin:$PATH

cat >"$WORK/deploy/deploy.sh" <<'DEPLOY'
#!/usr/bin/env bash
echo "asked for $1"
sleep 1
echo "$1" >asked
[[ $1 != bad ]]
DEPLOY

# Every name server.sh wants, then values with characters that Compose or a shell could trip over.
while read -r name; do export "$name="; done < <(sed -n 's/^\([A-Z_]*\)=.*/\1/p' "$SOURCE/.env.example")
export SITE_HOST=localhost APP_URL=https://localhost SMTP_URL='smtps://me:a%2Fb+c@localhost:465'
export BETTER_AUTH_SECRET='a$b${c}#d "e" `f` =g' MAIL_FROM='Practice Hunts <no-reply@localhost>'
export LITESTREAM_BUCKET=practice LITESTREAM_ACCESS_KEY_ID=id LITESTREAM_SECRET_ACCESS_KEY=se/cr+et

echo '=== refused before the server is touched'
refuses 'usage' "$SERVER" deploy 'x; reboot'
refuses 'MAIL_FROM is empty' env MAIL_FROM= "$SERVER" deploy r1
refuses "SIGNUP_MODE isn't passed on" env -u SIGNUP_MODE "$SERVER" deploy r1
refuses 'SMTP_URL holds a quote' env SMTP_URL="a'b" "$SERVER" deploy r1
ssh-keygen -q -t ed25519 -N '' -f "$WORK/other"
refuses "the server isn't ready" env HOST_KEYS="$WORK/other.pub" "$SERVER" deploy r1
refuses "the server isn't ready" env NO_SERVER=NotFoundException "$SERVER" deploy r1
expect 'nothing arrived' '' "$(sudo ls "$BOX")"

echo '=== a deploy'
said=$("$SERVER" deploy r1)
expect 'its output is shown' 'asked for r1' "$said"
expect 'deploy.sh got the tag' r1 "$(sudo cat "$BOX/asked")"
expect 'settings are private' '600 deploy' "$(sudo stat --format '%a %U' "$BOX/.env")"
expect 'the Caddyfile arrived' yes "$(sudo cmp "$SOURCE/caddy/Caddyfile" "$BOX/caddy/Caddyfile" && echo yes)"
read_back() { # what Compose makes of the settings, as the app would get them
  sudo -u deploy env -i PATH="$PATH" HOME=/home/deploy IMAGE_TAG=r1 \
    docker compose --project-directory "$BOX" config --format json |
    node -e "
      const app = JSON.parse(require('fs').readFileSync(0)).services.app.environment;
      console.log(app[process.argv[1]]);" "$1"
}
for name in BETTER_AUTH_SECRET MAIL_FROM SMTP_URL; do
  # Compose prints a dollar sign as two.
  expect "$name survives" "${!name}" "$(read_back "$name" | sed 's/\$\$/$/g')"
done

echo '=== the next one'
echo "IMAGE_TAG='r1'" | sudo tee -a "$BOX/.env" >/dev/null
"$SERVER" deploy r2 >/dev/null
expect 'the running tag is kept' "IMAGE_TAG='r1'" "$(sudo grep '^IMAGE_TAG' "$BOX/.env")"
refuses 'asked for bad' "$SERVER" deploy bad

echo '=== a lost connection does not stop a deploy'
sudo rm "$BOX/asked"
sed -i 's/^sleep 1/sleep 6/' "$WORK/deploy/deploy.sh"
"$SERVER" deploy r3 >"$WORK/lost" 2>&1 &
until sudo grep -q 'asked for r3' "$BOX/deploy.log"; do sleep 0.2; done
sudo pkill -KILL -u deploy sshd
wait $! && { echo 'the connection was not lost' >&2; exit 1; }
expect 'not finished yet' no "$(sudo test -e "$BOX/asked" && echo yes || echo no)"
sleep 8
expect 'finished without us' r3 "$(sudo cat "$BOX/asked")"

echo '=== stop and start'
sudo -u deploy tee "$BOX/compose.yaml" >/dev/null <<'COMPOSE'
name: practice
x-idle: &idle { image: 'busybox:1.37', init: true, command: ['sleep', '600'] }
services:
  app: *idle
  stats: *idle
  litestream:
    <<: *idle
    command: ['sh', '-c', 'trap "exit $$LAST_COPY" TERM; sleep 600 & wait']
    environment: { LAST_COPY: '${LAST_COPY:-0}' }
COMPOSE
in_box() { sudo -u deploy docker compose --project-directory "$BOX" "$@"; }
in_box up --detach --quiet-pull
"$SERVER" stop
expect 'stopped' '' "$(in_box ps --services --status running)"
"$SERVER" start
expect 'started' 'app litestream stats' "$(in_box ps --services --status running | sort | xargs)"
sudo -u deploy LAST_COPY=1 docker compose --project-directory "$BOX" up --detach
refuses 'the last changes did not reach S3' "$SERVER" stop
in_box down --timeout 1
expect 'no server is fine' 'server: there is no server yet' "$(NO_SERVER=NotFoundException "$SERVER" stop)"
refuses "can't reach the server" env NO_SERVER=AccessDeniedException "$SERVER" stop
refuses 'verification failed' env HOST_KEYS="$WORK/other.pub" "$SERVER" stop
sudo rm "$BOX/compose.yaml"
expect 'a server without a site is fine' 'server: no site on it' "$("$SERVER" stop)"

echo '=== all good'
