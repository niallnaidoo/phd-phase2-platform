#!/bin/bash
# Pull a copy for analysis (11 Dec addendum, Part H). Niall runs this on his own computer, signed in to AWS as himself
# (aws configure or aws sso login). It never runs on the server and holds no keys.
#
#   deploy/aws/pull.sh <local folder> [bucket]      (or set PHASE2_BUCKET; the bucket name is a stack output)
#
# Downloads the latest study.db backup and the latest raw export from the bucket in af-south-1, checks each against
# the checksum the server wrote beside it, unpacks the export and checks every file in it, and only then writes
# MANIFEST.txt (date, file names, checksums). On any mismatch it stops, removes what it downloaded and writes no manifest.
# people.db is never pulled: identity stays on the server and in its own backups.
set -euo pipefail
dest=${1:-}; bucket=${2:-${PHASE2_BUCKET:-}}
[ -n "$dest" ] && [ -n "$bucket" ] || { echo "Use: deploy/aws/pull.sh <local folder> [bucket]   (or set PHASE2_BUCKET)"; exit 2; }
AWS=${PHASE2_AWS_CLI:-aws}
region=${AWS_REGION:-af-south-1}
sha() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
latest() { "$AWS" s3 ls "s3://$bucket/$1/" --region "$region" | awk '{print $4}' | grep -E "$2" | sort | tail -1; }

echo "Reminder: $dest must be on an encrypted drive (FileVault on, or an encrypted external disk). The data are keyed by session code only, but they are study data under the ethics approval."
study=$(latest backups '^study-.*\.db\.gz$'); exp=$(latest exports '^export-.*\.tar\.gz$')
[ -n "$study" ] || { echo "No study.db backup found in s3://$bucket/backups/"; exit 1; }
[ -n "$exp" ] || { echo "No raw export found in s3://$bucket/exports/"; exit 1; }

run=$dest/pull-$(date +%Y-%m-%d-%H%M%S)
mkdir -p "$run"; chmod 700 "$run"
fail() { echo "STOPPED: $1. Nothing kept, no manifest written." >&2; rm -rf "$run"; exit 1; }
get() {   # get <prefix> <name>: the file and its .sha256, then compare
  "$AWS" s3 cp "s3://$bucket/$1/$2" "$run/$2" --region "$region" --only-show-errors || fail "could not download $1/$2"
  "$AWS" s3 cp "s3://$bucket/$1/$2.sha256" "$run/$2.sha256" --region "$region" --only-show-errors || fail "no checksum for $1/$2"
  want=$(awk '{print $1}' "$run/$2.sha256"); got=$(sha "$run/$2")
  [ -n "$want" ] && [ "$want" = "$got" ] || fail "checksum mismatch for $2 (expected $want, got $got)"
  rm "$run/$2.sha256"
}
get backups "$study"
get exports "$exp"
# The export's own file list: every file inside is checked too.
tar -xzf "$run/$exp" -C "$run" || fail "could not unpack $exp"
inner=$run/${exp%.tar.gz}
[ -f "$inner/SHA256SUMS" ] || fail "the export has no SHA256SUMS"
while read -r want name; do [ "$(sha "$inner/$name")" = "$want" ] || fail "checksum mismatch inside the export: $name"; done < "$inner/SHA256SUMS"

{
  echo "Phase 2 pull, $(date -u +%Y-%m-%dT%H:%M:%SZ) (UTC)"
  echo "Bucket: s3://$bucket (region $region)"
  echo "Kept on an encrypted drive. Session codes only: no name, email or payment detail."
  echo
  echo "sha256  file"
  echo "$(sha "$run/$study")  $study"
  echo "$(sha "$run/$exp")  $exp"
  while read -r want name; do echo "$want  ${exp%.tar.gz}/$name"; done < "$inner/SHA256SUMS"
} > "$run/MANIFEST.txt"
chmod -R go-rwx "$run"
echo "Done: $run"
echo "Reminder: keep this folder on an encrypted drive, and delete local copies at the end of the retention period."
