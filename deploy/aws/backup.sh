#!/bin/bash
# Nightly: a consistent copy of study.db, compressed, to S3 in Cape Town (encrypted with the stack's KMS key).
# With email sign-in (10 Dec), identity/people.db is copied too, to its own prefix and under its own KMS key
# (PHASE2_PEOPLE_KMS_KEY), so the two can be restored, and their access granted, separately.
# The payment file is never backed up. Runs as the phase2 user from phase2-backup.timer.
set -euo pipefail
stamp=$(date +%Y-%m-%d-%H%M)
tmp=/var/lib/phase2/backup/study-$stamp.db
ptmp=/var/lib/phase2/backup/people-$stamp.db
trap 'rm -f "$tmp" "$tmp.gz" "$ptmp" "$ptmp.gz"' EXIT
/usr/local/bin/node --disable-warning=ExperimentalWarning server/backup.mjs "$tmp"
gzip -9 "$tmp"
aws s3 cp --only-show-errors "$tmp.gz" "s3://$PHASE2_BUCKET/backups/study-$stamp.db.gz" --sse aws:kms --sse-kms-key-id "$PHASE2_KMS_KEY"
echo "backup sent: backups/study-$stamp.db.gz"
if [ -f /var/lib/phase2/identity/people.db ]; then
  if [ -z "${PHASE2_PEOPLE_KMS_KEY:-}" ]; then echo "people.db NOT backed up: PHASE2_PEOPLE_KMS_KEY is not set" >&2; exit 1; fi
  /usr/local/bin/node --disable-warning=ExperimentalWarning server/backup.mjs "$ptmp" --people
  gzip -9 "$ptmp"
  aws s3 cp --only-show-errors "$ptmp.gz" "s3://$PHASE2_BUCKET/identity-backups/people-$stamp.db.gz" --sse aws:kms --sse-kms-key-id "$PHASE2_PEOPLE_KMS_KEY"
  echo "backup sent: identity-backups/people-$stamp.db.gz"
fi
