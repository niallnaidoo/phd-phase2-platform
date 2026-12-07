#!/bin/bash
# Nightly: a consistent copy of study.db, compressed, to S3 in Cape Town (encrypted with the stack's KMS key).
# The payment file is never backed up. Runs as the phase2 user from phase2-backup.timer.
set -euo pipefail
stamp=$(date +%Y-%m-%d-%H%M)
tmp=/var/lib/phase2/backup/study-$stamp.db
trap 'rm -f "$tmp" "$tmp.gz"' EXIT
/usr/local/bin/node --disable-warning=ExperimentalWarning server/backup.mjs "$tmp"
gzip -9 "$tmp"
aws s3 cp --only-show-errors "$tmp.gz" "s3://$PHASE2_BUCKET/backups/study-$stamp.db.gz" --sse aws:kms --sse-kms-key-id "$PHASE2_KMS_KEY"
echo "backup sent: backups/study-$stamp.db.gz"
