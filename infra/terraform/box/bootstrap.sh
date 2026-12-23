#!/usr/bin/env bash
# Makes a new Ubuntu 24.04 server ready for deploy/deploy.sh: bootstrap.sh '<public key of the deploy user>'
#
# Runs once, as root, on the server's first start (main.tf). Its output is in /var/log/cloud-init-output.log, and
# /opt/ga-hunts/.ready exists only if every step worked. CI runs it for real on a throwaway machine (test/bootstrap.sh).
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a

DEPLOY_KEY=${1:?usage: bootstrap.sh <public key of the deploy user>}

# Ubuntu's own first update may hold the package lock. Error-Mode: a list that couldn't be fetched is otherwise only a warning.
apt_get() {
  local try
  for try in 1 2 3 4 5 6; do
    apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 -o APT::Update::Error-Mode=any -y "$@" && return 0
    echo "bootstrap: apt-get $1 failed (try $try)" >&2
    sleep 10
  done
  return 1
}

echo '=== swap: a booklet import can need more than the 2 GB of memory'
if [[ ! -e /swapfile ]]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
echo 'vm.swappiness = 10' >/etc/sysctl.d/60-ga-hunts.conf
sysctl --quiet --load /etc/sysctl.d/60-ga-hunts.conf

echo '=== SSH: keys only. Before 50-cloud-init.conf by name, because the first setting read wins'
cat >/etc/ssh/sshd_config.d/10-ga-hunts.conf <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
CONF
mkdir -p /run/sshd
sshd -t
systemctl restart ssh

echo '=== the deploy user. Before the slow steps: the workflow already tries to sign in, and fail2ban counts failures'
id deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
install -d -o deploy -g deploy -m 700 /home/deploy/.ssh
echo "$DEPLOY_KEY" >/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys

echo '=== packages'
apt_get update
apt_get install ca-certificates curl fail2ban python3-systemd unattended-upgrades
install -d -m 755 /etc/apt/keyrings
curl --fail --silent --show-error --location --retry 5 --output /etc/apt/keyrings/docker.asc \
  https://download.docker.com/linux/ubuntu/gpg
chmod a+r /etc/apt/keyrings/docker.asc
cat >/etc/apt/sources.list.d/docker.sources <<CONF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "$VERSION_CODENAME")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
CONF
apt_get update
apt_get install docker-ce docker-ce-cli containerd.io docker-compose-plugin
systemctl enable --now docker

echo '=== security updates every day, with a restart at 18:00 UTC (1 or 2 PM in Georgia) when one needs it'
# Midday, because hunters look things up before dawn and in the evening.
# Docker is left out: updating it stops the site for a moment, and a rebuild brings a new one.
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'CONF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
CONF
cat >/etc/apt/apt.conf.d/60ga-hunts <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "18:00";
CONF
systemctl enable --now unattended-upgrades

echo '=== fail2ban: an address that keeps failing to sign in over SSH is shut out for an hour'
cat >/etc/fail2ban/jail.d/ga-hunts.local <<'CONF'
[sshd]
enabled = true
backend = systemd
bantime = 1h
CONF
systemctl enable fail2ban
systemctl restart fail2ban

echo '=== the folder deploy.sh lives in'
# Being in the docker group is as good as being root; what the deploy user doesn't have is a password or sudo.
usermod --append --groups docker deploy
install -d -o deploy -g deploy -m 750 /opt/ga-hunts

touch /opt/ga-hunts/.ready
echo '=== ready'
