#!/bin/bash
# Nightly, on the server, as the phase2 user (phase2-backup.timer). Everything goes to the S3 bucket in af-south-1.
#   backups/study-<stamp>.db.gz            a consistent copy of study.db, under the stack's KMS key (PHASE2_KMS_KEY)
#   exports/export-<stamp>.tar.gz          the full raw export made from that same copy (11 Dec, Part H): keyed by
#                                          session code, never a name, email or payment detail; same key
#   identity-backups/people-<stamp>.db.gz  identity/people.db, when email sign-in is on, under its own key
#                                          (PHASE2_PEOPLE_KMS_KEY), so access to it is granted and revoked separately
# Beside each file goes <file>.sha256, which deploy/aws/pull.sh checks after downloading.
# The payment file is never backed up: bank details are deleted once people are paid, and a backup would bring them back.
set -euo pipefail
stamp=$(date +%Y-%m-%d-%H%M)
work=/var/lib/phase2/backup
tmp=$work/study-$stamp.db
ptmp=$work/people-$stamp.db
exp=$work/export-$stamp
trap 'rm -rf "$tmp" "$tmp.gz" "$ptmp" "$ptmp.gz" "$exp" "$exp.tar.gz" "$work"/*.sha256' EXIT
export TMPDIR=$work   # the service may write only under /var/lib/phase2
node() { /usr/local/bin/node --disable-warning=ExperimentalWarning "$@"; }
# put <local file> <key>: the file and its checksum, both encrypted with the given KMS key
put() {
  local f=$1 key=$2 kms=$3
  ( cd "$(dirname "$f")" && sha256sum "$(basename "$f")" ) > "$f.sha256"
  aws s3 cp --only-show-errors "$f" "s3://$PHASE2_BUCKET/$key" --sse aws:kms --sse-kms-key-id "$kms"
  aws s3 cp --only-show-errors "$f.sha256" "s3://$PHASE2_BUCKET/$key.sha256" --sse aws:kms --sse-kms-key-id "$kms"
  echo "sent: $key"
}

node server/backup.mjs "$tmp"
node server/export-all.mjs "$tmp" "$exp"
tar -czf "$exp.tar.gz" -C "$work" "export-$stamp"
gzip -9 "$tmp"
put "$tmp.gz" "backups/study-$stamp.db.gz" "$PHASE2_KMS_KEY"
put "$exp.tar.gz" "exports/export-$stamp.tar.gz" "$PHASE2_KMS_KEY"

if [ -f /var/lib/phase2/identity/people.db ]; then
  if [ -z "${PHASE2_PEOPLE_KMS_KEY:-}" ]; then echo "people.db NOT backed up: PHASE2_PEOPLE_KMS_KEY is not set" >&2; exit 1; fi
  node server/backup.mjs "$ptmp" --people
  gzip -9 "$ptmp"
  put "$ptmp.gz" "identity-backups/people-$stamp.db.gz" "$PHASE2_PEOPLE_KMS_KEY"
fi
