#!/usr/bin/env bash
# Runs the real bootstrap.sh on this machine and checks the result: infra/terraform/box/test/bootstrap.sh
#
# It changes SSH, users, swap and packages, so it only runs on GitHub's throwaway machines.
set -euo pipefail

[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || {
  echo 'This changes the machine it runs on: only for a GitHub-hosted runner.' >&2
  exit 1
}

HERE=$(cd "$(dirname "$0")" && pwd)
KEYS=$(mktemp -d)
ssh-keygen -q -t ed25519 -N '' -C practice -f "$KEYS/deploy"

sudo bash "$HERE/../bootstrap.sh" "$(cat "$KEYS/deploy.pub")"

expect() { # expect <what> <wanted> <got>
  [[ $3 == "$2" ]] || { echo "$1: wanted '$2', got '$3'" >&2; exit 1; }
  echo "ok: $1"
}

as_deploy() {
  ssh -i "$KEYS/deploy" -o BatchMode=yes -o StrictHostKeyChecking=accept-new \
    -o UserKnownHostsFile="$KEYS/known_hosts" deploy@localhost "$@"
}

ssh_setting() {
  sudo sshd -T | awk -v name="$1" '$1 == name { print $2 }'
}

expect 'ready' yes "$(as_deploy 'test -e /opt/ga-hunts/.ready && echo yes')"
expect 'deploy writes its folder' yes "$(as_deploy 'touch /opt/ga-hunts/x && rm /opt/ga-hunts/x && echo yes')"
expect 'deploy runs containers' yes "$(as_deploy 'docker run --rm hello-world >/dev/null && echo yes')"
expect 'deploy has Compose' yes "$(as_deploy 'docker compose version >/dev/null && echo yes')"
expect 'deploy has what deploy.sh calls' yes "$(as_deploy 'command -v curl >/dev/null && command -v flock >/dev/null && echo yes')"
expect 'deploy has no sudo' no "$(as_deploy 'sudo -n true 2>/dev/null && echo yes || echo no')"
expect 'no passwords over SSH' no "$(ssh_setting passwordauthentication)"
expect 'no keyboard passwords over SSH' no "$(ssh_setting kbdinteractiveauthentication)"
expect 'no root over SSH' no "$(ssh_setting permitrootlogin)"
expect 'fail2ban watches SSH' yes "$(sudo fail2ban-client status sshd >/dev/null && echo yes)"
expect 'security updates' 1 "$(apt-config dump APT::Periodic::Unattended-Upgrade | grep -c '"1"')"
expect 'restarts for them' 1 "$(apt-config dump Unattended-Upgrade::Automatic-Reboot | grep -c 'Reboot "true"')"
expect 'restarts at midday in Georgia' 1 "$(apt-config dump Unattended-Upgrade::Automatic-Reboot-Time | grep -c '"18:00"')"
expect 'swap' yes "$(swapon --show=NAME --noheadings | grep -qx /swapfile && echo yes)"
expect 'swap after a restart' 1 "$(grep -c '^/swapfile ' /etc/fstab)"

echo '=== all good'
