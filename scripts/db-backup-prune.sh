#!/usr/bin/env bash
# Retention pruning for the logical Postgres backups (issue #33).
#
# Keeps a grandfather-father-son set of the dumps written by
# scripts/db-backup.sh (defaults: 7 daily / 4 weekly / 12 monthly) and removes
# the rest together with their <dump>.sha256 sidecars.
#
# Safety rules:
#   - only files matching the db-backup.sh naming scheme are considered:
#       signalo-<YYYYmmddTHHMMSSZ>.dump
#       signalo-<database>-<YYYYmmddTHHMMSSZ>.dump
#     anything else (encrypted copies, manual copies, unrelated files) is
#     never touched;
#   - the newest dump is always kept;
#   - a sidecar is only removed together with its dump, never on its own;
#   - the reference point for "age" is the newest dump, not the wall clock,
#     so the result is deterministic and safe on a clock-skewed host;
#   - dry-run is available and prints exactly what would be removed.
#
# Environment:
#   BACKUP_DIR                 default: backups (relative to the repo root)
#   BACKUP_RETENTION_DAILY     default 7
#   BACKUP_RETENTION_WEEKLY    default 4
#   BACKUP_RETENTION_MONTHLY   default 12
#   BACKUP_PRUNE_DRY_RUN=1     same as --dry-run
#
# Usage: scripts/db-backup-prune.sh [--dry-run|--help]
set -euo pipefail

script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
repo_root="$(CDPATH= cd -- "$script_dir/.." && pwd)"

usage() {
  cat <<'EOF'
Usage: scripts/db-backup-prune.sh [--dry-run]

Prunes the backups written by scripts/db-backup.sh down to the configured
7 daily / 4 weekly / 12 monthly set (see BACKUP_RETENTION_* in the header).
Only signalo-<timestamp>.dump / signalo-<database>-<timestamp>.dump files and
their .sha256 sidecars are considered; the newest dump is always kept.

Options:
  --dry-run   Print WOULD_PRUNE lines without deleting anything
  --help, -h  Show this help
EOF
}

dry_run=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) dry_run=1 ;;
    --help | -h)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown option: $arg (see --help)" >&2
      exit 2
      ;;
  esac
done
if [[ "${BACKUP_PRUNE_DRY_RUN:-0}" == "1" ]]; then
  dry_run=1
fi

backup_dir="${BACKUP_DIR:-backups}"
case "$backup_dir" in
  /*) ;;
  *) backup_dir="$repo_root/$backup_dir" ;;
esac

daily_quota="${BACKUP_RETENTION_DAILY:-7}"
weekly_quota="${BACKUP_RETENTION_WEEKLY:-4}"
monthly_quota="${BACKUP_RETENTION_MONTHLY:-12}"
for pair in \
  "BACKUP_RETENTION_DAILY=$daily_quota" \
  "BACKUP_RETENTION_WEEKLY=$weekly_quota" \
  "BACKUP_RETENTION_MONTHLY=$monthly_quota"; do
  value="${pair#*=}"
  if [[ ! "$value" =~ ^[0-9]+$ ]]; then
    echo "error: ${pair%%=*} must be a non-negative integer (got '$value')" >&2
    exit 2
  fi
done

# Refuse obviously dangerous targets: only a dedicated directory is pruned.
if [[ -z "$backup_dir" || "$backup_dir" == "/" ]]; then
  echo "error: refusing to prune BACKUP_DIR='$backup_dir'" >&2
  exit 2
fi
if [[ ! -d "$backup_dir" ]]; then
  echo "BACKUP_PRUNE_OK"
  echo "  dir: $backup_dir (does not exist; nothing to prune)"
  exit 0
fi

dump_re='^signalo(-[A-Za-z0-9_]+)?-([0-9]{8}T[0-9]{6}Z)\.dump$'

entries=()
newest_epoch=0
newest_path=""
shopt -s nullglob
for path in "$backup_dir"/*.dump; do
  base="${path##*/}"
  if [[ ! "$base" =~ $dump_re ]]; then
    continue
  fi
  ts="${BASH_REMATCH[2]}"
  iso="${ts:0:4}-${ts:4:2}-${ts:6:2}T${ts:9:2}:${ts:11:2}:${ts:13:2}Z"
  if ! epoch="$(date -u -d "$iso" +%s 2>/dev/null)"; then
    echo "warning: cannot parse timestamp in $base; leaving it alone" >&2
    continue
  fi
  entries+=("$epoch"$'\t'"$path")
  if ((epoch > newest_epoch)); then
    newest_epoch="$epoch"
    newest_path="$path"
  fi
done

if ((${#entries[@]} == 0)); then
  echo "BACKUP_PRUNE_OK"
  echo "  dir: $backup_dir"
  echo "  dumps: 0 (nothing matching $dump_re)"
  exit 0
fi

# Tier windows are derived from the quotas: daily for N days, weekly for the
# next N weeks, monthly for the next N (calendar) months. Quotas are hard caps
# even when a window contains more buckets than the quota.
weekly_start="$daily_quota"
weekly_end="$((daily_quota + weekly_quota * 7))"
monthly_end="$((weekly_end + monthly_quota * 31))"

declare -A seen_daily=() seen_weekly=() seen_monthly=()
daily_kept=0
weekly_kept=0
monthly_kept=0
kept=0
prune_paths=()

# Newest first: age grows monotonically, so tiers are visited in order.
while IFS=$'\t' read -r epoch path; do
  [[ -n "$path" ]] || continue
  base="${path##*/}"
  if [[ ! "$base" =~ $dump_re ]]; then
    continue
  fi
  ts="${BASH_REMATCH[2]}"
  age_days="$(((newest_epoch - epoch) / 86400))"
  keep=0

  if ((age_days < weekly_start)); then
    bucket="${ts:0:8}" # UTC calendar day
    if [[ -z "${seen_daily[$bucket]:-}" ]] && ((daily_kept < daily_quota)); then
      seen_daily[$bucket]=1
      daily_kept="$((daily_kept + 1))"
      keep=1
    fi
  elif ((age_days < weekly_end)); then
    bucket="$(date -u -d "@$epoch" +%G-W%V)" # ISO week
    if [[ -z "${seen_weekly[$bucket]:-}" ]] && ((weekly_kept < weekly_quota)); then
      seen_weekly[$bucket]=1
      weekly_kept="$((weekly_kept + 1))"
      keep=1
    fi
  elif ((age_days < monthly_end)); then
    bucket="${ts:0:6}" # UTC calendar month
    if [[ -z "${seen_monthly[$bucket]:-}" ]] && ((monthly_kept < monthly_quota)); then
      seen_monthly[$bucket]=1
      monthly_kept="$((monthly_kept + 1))"
      keep=1
    fi
  fi

  if ((keep)); then
    kept="$((kept + 1))"
  elif [[ "$path" == "$newest_path" ]]; then
    # Defensive: quotas may all be zero; the newest dump is still kept.
    kept="$((kept + 1))"
  else
    prune_paths+=("$path")
  fi
done < <(printf '%s\n' "${entries[@]}" | sort -t $'\t' -k1,1nr)

for path in "${prune_paths[@]}"; do
  if ((dry_run)); then
    printf 'WOULD_PRUNE: %s\n' "${path##*/}"
    if [[ -f "$path.sha256" ]]; then
      printf 'WOULD_PRUNE: %s.sha256\n' "${path##*/}"
    fi
  else
    rm -f -- "$path" "$path.sha256"
    printf 'PRUNED: %s\n' "${path##*/}"
  fi
done

echo "BACKUP_PRUNE_OK"
echo "  dir: $backup_dir"
echo "  dumps: $((kept + ${#prune_paths[@]})) total, $kept kept, ${#prune_paths[@]} pruned"
echo "  tiers: daily=$daily_kept/$daily_quota weekly=$weekly_kept/$weekly_quota monthly=$monthly_kept/$monthly_quota"
if ((dry_run)); then
  echo "  dry-run: yes (nothing was deleted)"
else
  echo "  dry-run: no"
fi
