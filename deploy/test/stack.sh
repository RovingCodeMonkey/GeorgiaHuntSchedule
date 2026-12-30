#!/usr/bin/env bash
# A practice run of the real deploy files on this machine: deploy/test/stack.sh <image>
#
# First start, a release that migrates, going back to an earlier moment, a release whose migration fails, one that doesn't
# start, a server lost and restored from S3, a migration that damages the database, and the visit counter. Needs Docker
# Compose 2.24.4 or newer, and ports 80, 443 and 5000 of 127.0.0.1. It deletes the ga-hunts volumes, so never run it on a server; it stops if there are any. CI runs it on every pull request that changes the app or these files (.github/workflows/check.yml).
set -euo pipefail

BASE=${1:?usage: stack.sh <image>}
REPO=localhost:5000/ga-hunts
SOURCE=$(cd "$(dirname "$0")/.." && pwd)

if [[ -n $(docker volume ls -q --filter name=ga-hunts_) ]]; then
  echo 'There are ga-hunts volumes on this machine: not touching them.' >&2
  exit 1
fi

BOX=$(mktemp -d)
cp -r "$SOURCE/caddy" "$BOX"
cp "$SOURCE"/{compose.yaml,litestream.yml,deploy.sh,restore.sh} "$SOURCE/test/compose.test.yaml" "$BOX"
cd "$BOX"
export COMPOSE_FILE=compose.yaml:compose.test.yaml

finish() {
  local code=$?
  if ((code != 0)); then
    echo "=== FAILED: ${STEP:-set-up}" >&2
    IMAGE_TAG=${IMAGE_TAG:-r1} docker compose logs --tail 60 >&2 || true
    # "Address already in use": by what?
    sudo -n ss --listening --tcp --numeric --processes >&2 || true
  fi
  IMAGE_TAG=r1 docker compose --profile tools down --volumes --timeout 5 >/dev/null 2>&1 || true
  docker rm -f ga-hunts-registry >/dev/null 2>&1 || true
  rm -rf "$BOX"
  exit "$code"
}
trap finish EXIT

step() {
  STEP=$*
  echo "=== $STEP"
}

expect() { # expect <what> <wanted> <got>
  [[ $3 == "$2" ]] || { echo "$1: wanted '$2', got '$3'" >&2; exit 1; }
}

running() {
  curl --silent --show-error --max-time 40 https://localhost/health | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'
}

must_fail() {
  if "$@"; then
    echo "should have failed: $*" >&2
    exit 1
  fi
}

in_app() {
  docker compose exec -T app "$@"
}

query() { # query <method> <sql>
  in_app node -e "
    const db = new (require('better-sqlite3'))('/data/hunts.db');
    console.log(JSON.stringify(db.prepare(process.argv[2])[process.argv[1]]()));
    db.close();" "$@"
}

counted() { # counted <sql>: from the visit counter's own database
  docker compose exec -T stats goatcounter db query -format=csv "$1" | sed -n 2p # under its heading
}

# release <tag> <image it starts from> [extra Dockerfile lines]
release() {
  docker build --quiet --tag "$REPO:$1" - >/dev/null <<DOCKERFILE
FROM $2
ENV APP_VERSION=$1
USER root
${3:-}
USER node
DOCKERFILE
  docker push --quiet "$REPO:$1" >/dev/null
}

# A Dockerfile line adding a migration, newer than every other.
migration() { # migration <name> <sql>
  local script="const fs = require('fs'), file = 'drizzle/sqlite/meta/_journal.json', j = JSON.parse(fs.readFileSync(file));"
  script+=" const last = j.entries.at(-1); j.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '$1' });"
  script+=" fs.writeFileSync(file, JSON.stringify(j)); fs.writeFileSync('drizzle/sqlite/$1.sql', '$2');"
  echo "RUN node -e \"$script\""
}

step 'practice releases, in a registry on this machine'
docker run --detach --name ga-hunts-registry --publish 127.0.0.1:5000:5000 registry:3 >/dev/null
for _ in $(seq 30); do curl --silent --fail http://localhost:5000/v2/ >/dev/null && break || sleep 1; done
release r1 "$BASE"
release r2 "$BASE" "$(migration 9998_practice 'CREATE TABLE practice (n integer);')"
release r3 "$REPO:r2" "$(migration 9999_broken 'CREATE TABLE practice (n integer);')"
release r4 "$REPO:r2" 'CMD ["node", "-e", "console.error(\"practice crash\"); process.exit(1)"]'
release r5 "$REPO:r2" "$(migration 9999_orphans 'DELETE FROM hunts WHERE id = (SELECT MIN(hunt_id) FROM hunt_counties);')"
docker image rm "$REPO:r1" "$REPO:r2" "$REPO:r3" "$REPO:r4" "$REPO:r5" >/dev/null

cat >.env <<ENV
IMAGE_REPO=$REPO
SITE_HOST=localhost
APP_URL=https://localhost
BETTER_AUTH_SECRET=practice-only-practice-only-practice-only
SMTP_URL=smtp://localhost:25
MAIL_FROM='Practice <no-reply@localhost>'
LITESTREAM_BUCKET=practice
LITESTREAM_ACCESS_KEY_ID=practice
LITESTREAM_SECRET_ACCESS_KEY=practice-secret
STATS_URL=https://stats.localhost
ENV

step 'S3 stand-in, and Caddy with a certificate of its own for localhost'
IMAGE_TAG=r1 docker compose up --detach --no-deps s3 caddy
for _ in $(seq 30); do
  IMAGE_TAG=r1 docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt root.crt 2>/dev/null && break || sleep 1
done
export CURL_CA_BUNDLE=$BOX/root.crt

step 'the first start ever'
REQUIRE_EXISTING_DB=false ./deploy.sh r1
expect 'running release' r1 "$(running)"
expect 'the page' 200 "$(curl --silent --location --output /dev/null --write-out '%{http_code}' https://localhost/)"
expect 'the app sees no database-copy key' '' "$(in_app printenv | grep -i litestream || true)"
# A staff job ends before the container is full (API/src/infra/workers/job-thread.ts), so the app must know its limit.
expect 'the memory the app may use' $((1200 * 1024 * 1024)) "$(in_app node -p 'process.constrainedMemory()')"

step 'the visit counter counts, and shows its numbers to nobody'
expect 'its set-up made one site' 1 "$(counted 'select count(*) from sites')"
expect 'what a visit leaves' 150 "$(counted "select json_extract(cast(settings as text), '$.collect') from sites")"
expect 'the site may call it' 1 "$(curl --silent --output /dev/null --dump-header - https://localhost/hunt/georgia | grep -i '^content-security-policy' | grep -c 'https://stats.localhost')"
[[ $(curl --silent https://localhost/api/hunts/filters) == *'"statsUrl":"https://stats.localhost"'* ]] ||
  { echo 'the pages are not told about the counter' >&2; exit 1; }
[[ $(curl --silent --location https://stats.localhost/) == */user/requestlogin* ]] ||
  { echo 'the numbers are not behind a sign-in' >&2; exit 1; }
# As a page of the site sends it, with an address a visitor made up.
curl --silent --fail --output /dev/null --request POST --header 'Cf-Connecting-Ip: 192.0.2.1' \
  --user-agent 'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0' \
  'https://stats.localhost/count?p=%2Fhunt%2Fgeorgia&q=utm_source%3Dflyer'
hits() { counted 'select coalesce(sum(total), 0) from hit_counts'; }
for _ in $(seq 30); do [[ $(hits) == 1 ]] && break || sleep 1; done
expect 'the visit' 1 "$(hits)"
expect 'no list of single visits' 0 "$(counted 'select count(*) from hits')"
expect 'and its page' /hunt/georgia "$(counted 'select path from paths join hit_counts using (path_id)')"

step 'a wrong Caddyfile is refused before anything changes'
echo 'nonsense {' >caddy/Caddyfile
must_fail ./deploy.sh r2
expect 'running release' r1 "$(running)"

step 'a release with a migration and a new Caddyfile, on a server whose first start took too long'
rm .release
sed 's/encode zstd gzip/&\n\theader X-Practice yes/' "$SOURCE/caddy/Caddyfile" >caddy/new
mv caddy/new caddy/Caddyfile
echo 'PRACTICE=new' >>.env
./deploy.sh r2
expect 'running release' r2 "$(running)"
expect "Litestream's new setting" new "$(docker compose exec -T litestream printenv PRACTICE)"
expect 'the new Caddyfile' 1 "$(curl --silent --head https://localhost/health | grep -ci '^x-practice: yes')"
query run 'INSERT INTO practice VALUES (42)'
copies=$(docker compose exec -T s3 ls /s3/practice/snapshots)
[[ $copies == pre-r2-*.db ]] || { echo "copy before migrating: got '$copies'" >&2; exit 1; }
expect 'copies left on the server' '' "$(in_app ls /data/snapshots)"

step 'back to an earlier moment, and undone'
rows() { query all 'SELECT n FROM practice ORDER BY n'; }
sleep 3 # Litestream copies every second
moment=$(date --utc +%Y-%m-%dT%H:%M:%SZ)
sleep 2
query run 'UPDATE practice SET n = 13'
must_fail ./restore.sh 2020-01-01T00:00:00Z
must_fail ./restore.sh 2099-01-01T00:00:00Z
must_fail ./restore.sh yesterday
must_fail ./restore.sh undo
must_fail ./restore.sh pre-nothing.db
expect 'nothing changed' '[{"n":13}]' "$(rows)"
expect 'nothing left behind' '' "$(in_app sh -c 'ls -d /data/restore* 2>/dev/null || true')"
./restore.sh "$moment"
expect 'running release' r2 "$(running)"
expect 'before the mistake' '[{"n":42}]' "$(rows)"
./restore.sh undo
expect 'the replaced database' '[{"n":13}]' "$(rows)"
# The copy in S3 goes on from the restored database, and still has the moments before.
./restore.sh "$moment"
expect 'the same moment again' '[{"n":42}]' "$(rows)"
query run 'INSERT INTO practice VALUES (43)'

step 'Litestream keeps emptying the WAL during a bulk write'
# While Litestream runs, only it can empty that file. The app stays up, as in a staff import.
in_app node -e "
  const db = new (require('better-sqlite3'))('/data/hunts.db', { timeout: 20000 });
  db.exec('CREATE TABLE bulk (data blob)');
  const add = db.prepare('INSERT INTO bulk VALUES (randomblob(4000))');
  const round = db.transaction(() => { for (let i = 0; i < 2500; i++) add.run(); });
  let rounds = 0;
  const next = () => {
    round();
    if (++rounds < 12) return setTimeout(next, 2000);
    db.exec('DROP TABLE bulk');
    db.close();
  };
  next();"
wal=$(in_app stat -c %s /data/hunts.db-wal)
echo "WAL after writing 120 MB: $((wal / 1000000)) MB"
((wal < 60000000)) || { echo 'the WAL keeps growing' >&2; exit 1; }
expect 'still running' r2 "$(running)"

step 'a release whose migration fails: the old one stays'
must_fail ./deploy.sh r3
expect 'running release' r2 "$(running)"

step 'a release that does not start: the old one comes back'
must_fail ./deploy.sh r4
expect 'running release' r2 "$(running)"
expect 'remembered release' r2 "$(cat .release)"
grep -q 'practice crash' failed-release.log

step 'the weekly restore test passes on a copy of this database, and fails on an old one'
restore_test() {
  LITESTREAM_BUCKET=practice LITESTREAM_S3_ENDPOINT=http://s3:7070 DOCKER_NETWORK=ga-hunts_default \
    AWS_ACCESS_KEY_ID=practice AWS_SECRET_ACCESS_KEY=practice-secret "$SOURCE/restore-test.sh" "$REPO:r2"
}
restore_test
MAX_AGE_MINUTES=-1 must_fail restore_test

step 'the server is lost, and a new one restores the database'
docker compose stop app
expect 'the app closed its database and ended well' 0 "$(docker inspect --format '{{.State.ExitCode}}' "$(docker compose ps -aq app)")"
# Caddy keeps connections open: they must not hold up a deploy until they are cut.
logs=$(docker compose logs --no-log-prefix app)
[[ $logs == *'database closed'* && $logs != *'cutting off'* ]] || { echo 'the app waited for idle connections' >&2; exit 1; }
docker compose stop stats
docker compose stop litestream
# server.sh deletes a server only after this.
expect 'Litestream ended well' 0 "$(docker inspect --format '{{.State.ExitCode}}' "$(docker compose ps -aq litestream)")"
docker compose rm --force app litestream restore stats restore-stats volume-owner
docker volume rm ga-hunts_data ga-hunts_stats
rm .release
./deploy.sh r2
expect 'running release' r2 "$(running)"
expect 'the rows from before and after going back' '[{"n":42},{"n":43}]' "$(rows)"
expect 'the visit counted before' 1 "$(hits)"
expect 'the same counter, not a new one' 1 "$(counted 'select count(*) from sites')"

step 'a visit counter that cannot start does not hold up a release'
said=$(PRACTICE_STATS_DB=sqlite+/nowhere/db.sqlite3 ./deploy.sh r2 2>&1) || { echo "$said" >&2; exit 1; }
[[ $said == *"the visit counter isn't running"* ]] || { echo "no warning: $said" >&2; exit 1; }
expect 'running release' r2 "$(running)"
./deploy.sh r2
expect 'the visit is still there' 1 "$(hits)"

step 'a migration that damages the database stops this deploy and the next'
orphans() { query get 'SELECT COUNT(*) AS n FROM pragma_foreign_key_check'; }
damaged() { # damaged <when>: a query that fails doesn't count
  local n
  n=$(orphans)
  [[ $n =~ ^\{\"n\":[1-9] ]] || { echo "no broken references $1: '$n'" >&2; exit 1; }
}
must_fail ./deploy.sh r5
must_fail ./deploy.sh r5
expect 'running release' r2 "$(running)"
damaged 'after the practice migration'

step 'the copy from before that migration repairs it'
./restore.sh "$(docker compose exec -T s3 ls /s3/practice/snapshots | grep '^pre-r5-')"
expect 'broken references' '{"n":0}' "$(orphans)"
./restore.sh undo # even that one, when its owner wants it
damaged 'after undo'
./restore.sh undo
expect 'broken references' '{"n":0}' "$(orphans)"

step 'deploys work again, and a new litestream.yml reaches Litestream'
rm .blocked
before=$(docker compose ps -q litestream)
./deploy.sh r2
expect 'Litestream runs on' "$before" "$(docker compose ps -q litestream)"
{ cat litestream.yml; echo '# practice'; } >litestream.new
mv litestream.new litestream.yml
./deploy.sh r2
expect "Litestream's settings" '# practice' "$(docker compose exec -T litestream tail -n 1 /etc/litestream.yml)"
expect 'running release' r2 "$(running)"
expect 'the rows' '[{"n":42},{"n":43}]' "$(rows)"

step 'a key that S3 refuses is noticed'
cp .env env.good
sed -i 's/^LITESTREAM_SECRET_ACCESS_KEY=.*/LITESTREAM_SECRET_ACCESS_KEY=wrong/' .env
must_fail ./deploy.sh r2
expect 'running release' r2 "$(running)"
mv env.good .env
./deploy.sh r2

step 'a restore that was cut off is finished, and can be undone'
in_volume() { docker compose run --rm --no-deps -T app "$@"; }
docker compose stop app litestream
in_volume sh -ec '
  mkdir /data/restore-checked /data/before-restore.new
  cp /data/hunts.db* /data/restore-checked/
  node -e "
    const db = new (require(\"better-sqlite3\"))(\"/data/restore-checked/hunts.db\");
    db.exec(\"INSERT INTO practice VALUES (99)\");
    db.close();"
  for file in hunts.db-shm hunts.db-wal; do
    if test -e "/data/$file"; then mv "/data/$file" /data/before-restore.new/; fi
  done'
must_fail ./restore.sh undo
./restore.sh continue
expect 'running release' r2 "$(running)"
expect 'the checked database' '[{"n":42},{"n":43},{"n":99}]' "$(rows)"
./restore.sh undo
expect 'the replaced one' '[{"n":42},{"n":43}]' "$(rows)"
docker compose stop app
./restore.sh continue
expect 'nothing left to finish, but the site runs' '[{"n":42},{"n":43}]' "$(rows)"

step 'without its database the app refuses to start'
docker compose stop app litestream
in_volume sh -c 'rm -f /data/hunts.db*'
why=$(must_fail in_volume timeout 60 node dist/index.js 2>&1)
[[ $why == *REQUIRE_EXISTING_DB* ]] || { echo "wrong reason: $why" >&2; exit 1; }

echo '=== all good'
