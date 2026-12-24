#!/usr/bin/env bash
# Puts the database back to an earlier state, on the server: /opt/ga-hunts/restore.sh <which>
#
#   restore.sh 2027-07-04T11:30:00-04:00   a moment of the last 7 days (…-04:00 is Georgia's summer time, …-05:00 its winter
#                                          time, …Z is UTC)
#   restore.sh pre-<tag>-<time>.db         the copy deploy.sh made before a migration (snapshots/ in the S3 bucket)
#   restore.sh undo                        the database that the last restore replaced
#
# Everything written after that state disappears from the site. The new file is fetched and checked while the site runs, so
# until "changing over" nothing has changed. Then the site is down for some 15 seconds. When to use it: docs/ops/runbook.md.
# The practice deploy (test/stack.sh) runs all three.
set -euo pipefail
umask 077
cd "$(dirname "$0")"

die() {
  echo "restore: $*" >&2
  exit 1
}

WANTED=${1:-}
exec 9>.deploy.lock
flock -n 9 || die 'a deploy or another restore is running'

# The release that runs is named in .env. NEW and OLD are folders in the data volume.
export NEW=/data/restore OLD=/data/before-restore
in_new_app() {
  docker compose run --rm --no-deps -T --env NEW --env OLD "$@"
}

case $WANTED in
  undo)
    echo "restore: fetching the database that the last restore replaced"
    fetch() {
      in_new_app --env DATABASE_URL="sqlite:$OLD/hunts.db" app node dist/cli/backup.js --to "$NEW/hunts.db"
    }
    ;;
  pre-*.db)
    [[ $WANTED =~ ^[A-Za-z0-9_.-]+$ ]] || die "not a copy's name: $WANTED"
    echo "restore: fetching snapshots/$WANTED"
    fetch() {
      # shellcheck disable=SC2016
      docker compose run --rm --no-deps -T --entrypoint sh snapshot-upload \
        -c 'exec aws s3 cp --no-progress "s3://$BUCKET/snapshots/$1" -' -- "$WANTED" </dev/null |
        in_new_app app sh -c 'cat >"$NEW/hunts.db"'
    }
    ;;
  *)
    [[ $WANTED =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(Z|[+-][0-9]{2}:[0-9]{2})$ ]] ||
      die 'usage: restore.sh <moment, such as 2027-07-04T11:30:00-04:00> | <pre-….db> | undo'
    moment=$(date --date="$WANTED" +%s) || die "no such moment: $WANTED"
    # Litestream would quietly take the newest state.
    ((moment < $(date +%s))) || die "$WANTED is still to come"
    echo "restore: fetching the database of $(TZ=America/New_York date --date="$WANTED" '+%A %B %-d %Y, %-I:%M:%S %p') in Georgia"
    fetch() {
      docker compose run --rm --no-deps -T litestream restore -timestamp "$WANTED" -o "$NEW/hunts.db" /data/hunts.db </dev/null
    }
    ;;
esac

# shellcheck disable=SC2016
in_new_app app sh -c 'rm -rf "$NEW" && mkdir "$NEW"' </dev/null
# It holds accounts, so it doesn't stay behind.
give_up() {
  # shellcheck disable=SC2016
  in_new_app app sh -c 'rm -rf "$NEW"' </dev/null || true
  die "$*; nothing changed"
}
fetch || give_up 'could not fetch it'

echo 'restore: checking it'
in_new_app app node - <<'JS' || give_up 'it is not a whole database'
const db = new (require('better-sqlite3'))(`${process.env.NEW}/hunts.db`);
const problems = db.pragma('integrity_check', { simple: true }) !== 'ok' || db.pragma('foreign_key_check').length > 0;
const count = (table) => db.prepare(`SELECT COUNT(*) FROM "${table}"`).pluck().get();
const marked = new Date(db.pragma('user_version', { simple: true }) * 60_000);
console.log(`${count('user')} accounts, ${count('hunts')} hunts; the app's last hourly mark is from ${marked.toISOString()}`);
db.close();
process.exit(problems ? 1 : 0);
JS

echo 'restore: changing over'
# A lost connection must not leave the site stopped.
trap '' HUP
# The app first, so that Litestream copies its last writes. If it can't, `undo` still has them.
docker compose stop app
docker compose stop litestream
# With Litestream's own folder: its notes are about the old file.
# shellcheck disable=SC2016
in_new_app app sh -ec '
  if test -e /data/hunts.db; then
    rm -rf "$OLD"
    mkdir "$OLD"
    for file in hunts.db hunts.db-wal hunts.db-shm .hunts.db-litestream; do
      if test -e "/data/$file"; then mv "/data/$file" "$OLD/"; fi
    done
  fi
  mv "$NEW"/hunts.db* /data/
  rm -rf "$NEW"' </dev/null || die 'could not put it in place, and the site is stopped: see docs/ops/runbook.md'

# Litestream sees a database older than its copy in S3 and goes on from there, so every earlier moment can still be restored.
docker compose up --detach --no-deps litestream
docker compose up --detach --no-deps --wait --wait-timeout 120 app ||
  die 'the app does not start on it: "restore.sh undo" puts the replaced database back'
echo 'restore: done. "restore.sh undo" takes it back, until the next restore'
