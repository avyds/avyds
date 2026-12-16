#!/usr/bin/env bash
# Offsite copy of the logical Postgres backups (issue #33).
#
# Runs right after scripts/db-backup.sh from signalo-backup.service. It is a
# no-op unless OFFSITE_RSYNC_TARGET is configured (in /etc/signalo/backup.env
# on the host, never in the repo). No secret is read or printed here: rsync
# uses the host's SSH key/agent, configured outside the repository.
#
# Local retention pruning (7/4/12) must never erase the offsite history, so
# --delete is NOT added by default; an operator who puts it in
# OFFSITE_RSYNC_OPTS gets a warning.
#
# Environment:
#   BACKUP_DIR           default: backups (relative to the repo root)
#   OFFSITE_RSYNC_TARGET destination, e.g. backup-host:/srv/backups/signalo/
#   OFFSITE_RSYNC_OPTS   extra rsync options (default: -a)
#   OFFSITE_SSH_KEY      optional SSH identity file
#   OFFSITE_SSH_PORT     optional SSH port
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"

backup_dir="${BACKUP_DIR:-backups}"
case "$backup_dir" in
  /*) ;;
  *) backup_dir="$repo_root/$backup_dir" ;;
esac

target="${OFFSITE_RSYNC_TARGET:-}"
if [[ -z "$target" ]]; then
  echo "OFFSITE_SKIPPED: OFFSITE_RSYNC_TARGET is not set"
  exit 0
fi

if [[ ! -d "$backup_dir" ]]; then
  echo "error: backup directory not found: $backup_dir" >&2
  exit 1
fi
if ! command -v rsync >/dev/null 2>&1; then
  echo "error: rsync is required for the offsite copy" >&2
  exit 1
fi

opts=()
if [[ -n "${OFFSITE_RSYNC_OPTS:-}" ]]; then
  read -r -a opts <<<"$OFFSITE_RSYNC_OPTS"
fi
if [[ " ${opts[*]-} " == *" --delete "* ]]; then
  echo "warning: OFFSITE_RSYNC_OPTS contains --delete; local retention pruning will also delete the offsite history" >&2
fi

ssh_cmd=(ssh)
if [[ -n "${OFFSITE_SSH_KEY:-}" ]]; then
  ssh_cmd+=(-i "$OFFSITE_SSH_KEY" -o IdentitiesOnly=yes)
fi
if [[ -n "${OFFSITE_SSH_PORT:-}" ]]; then
  ssh_cmd+=(-p "$OFFSITE_SSH_PORT")
fi

# No secret is passed on the command line; SSH keys stay on the host.
rsync "${opts[@]}" -e "${ssh_cmd[*]}" "$backup_dir/" "$target"
echo "OFFSITE_OK: $backup_dir -> $target"
