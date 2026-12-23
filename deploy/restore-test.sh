#!/usr/bin/env bash
# Proves that the copy of the database in S3 can bring the site back: deploy/restore-test.sh <app image>
#
# Restores it into a temporary folder on this machine, checks it, and starts the app on it without a network. Needs
# Docker, LITESTREAM_BUCKET, and AWS keys in the environment that may read the bucket. The copy holds accounts: it is
# deleted at the end, never uploaded, and nothing from it or from the app's log is printed.
set -euo pipefail
umask 077

IMAGE=${1:?usage: restore-test.sh <app image>}
: "${LITESTREAM_BUCKET:?}"
HERE=$(cd "$(dirname "$0")" && pwd)
# The app marks the database every hour (API/src/services/heartbeat.ts), so an older copy means the copying stopped.
MAX_AGE_MINUTES=${MAX_AGE_MINUTES:-180}
APP=ga-hunts-restore-test
WORK=$(mktemp -d)
trap 'docker rm -f "$APP" >/dev/null 2>&1 || true; rm -rf "$WORK"' EXIT
ME=$(id -u):$(id -g)

echo '=== restore'
# The version that wrote the copy.
litestream=$(grep -oE 'litestream/litestream:[^ ]+' "$HERE/compose.yaml" | head -n 1)
docker run --rm --user "$ME" --network "${DOCKER_NETWORK:-bridge}" \
  --volume "$WORK:/copy" --volume "$HERE/litestream.yml:/etc/litestream.yml:ro" \
  --env LITESTREAM_BUCKET --env LITESTREAM_REGION=us-east-1 --env LITESTREAM_S3_ENDPOINT \
  --env AWS_ACCESS_KEY_ID --env AWS_SECRET_ACCESS_KEY --env AWS_SESSION_TOKEN \
  "$litestream" restore -o /copy/hunts.db /data/hunts.db

echo '=== the file itself'
docker run --rm --interactive --user "$ME" --network none --volume "$WORK:/copy" --env MAX_AGE_MINUTES="$MAX_AGE_MINUTES" \
  "$IMAGE" node - <<'JS'
const db = new (require('better-sqlite3'))('/copy/hunts.db');
const fail = (why) => {
  console.error(why);
  process.exit(1);
};
if (db.pragma('integrity_check', { simple: true }) !== 'ok') fail('integrity_check found damage');
const broken = db.pragma('foreign_key_check');
if (broken.length > 0) fail(`foreign_key_check: ${broken.length} broken rows in ${[...new Set(broken.map((r) => r.table))]}`);
const age = Math.floor(Date.now() / 60_000) - db.pragma('user_version', { simple: true });
if (age > Number(process.env.MAX_AGE_MINUTES)) fail(`the copy is ${age} minutes old: the server stopped copying, or the app isn't running`);
console.log(`whole, and ${age} minutes old`);
db.close();
JS

echo '=== the app on it'
docker run --detach --name "$APP" --user "$ME" --network none --volume "$WORK:/copy" \
  --env DATABASE_URL=sqlite:/copy/hunts.db --env REQUIRE_EXISTING_DB=true "$IMAGE" >/dev/null
docker exec --interactive "$APP" node - <<'JS'
const site = 'http://127.0.0.1:3000';
const post = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
(async () => {
  let health;
  for (let tries = 0; tries < 60 && !health?.ok; tries++) {
    if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
    health = await fetch(`${site}/health`).catch(() => undefined);
  }
  if (!health?.ok) throw new Error('the app did not start on the copy');
  const search = await fetch(`${site}/api/hunts/search`, { ...post, body: '{"season":"latest","limit":1}' });
  const { total } = await search.json();
  if (!(total > 0)) throw new Error(`the latest season has no hunts (status ${search.status})`);
  console.log(`it answers, with ${total} hunts in the latest season`);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
JS
echo '=== the copy works'
