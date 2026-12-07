#!/bin/bash
# On Niall's Mac: test, build, pack and upload a release to the stack's bucket. Uses his own AWS CLI sign-in.
#   deploy/aws/release.sh <bucket> [aws profile]
# Then, in Session Manager on the server: sudo phase2-deploy <the s3 address this prints>
set -euo pipefail
bucket=${1:?Use: deploy/aws/release.sh <bucket from the stack outputs> [aws profile]}
profile=${2:+--profile $2}
cd "$(dirname "$0")/../.."
npm test >/dev/null && echo "tests passed"
node build.mjs
name=phase2-$(date +%Y%m%d-%H%M%S)
COPYFILE_DISABLE=1 tar --no-mac-metadata --exclude='.DS_Store' -czf "/tmp/$name.tgz" package.json settings.json content engine server dist media deploy
aws s3 cp --only-show-errors "/tmp/$name.tgz" "s3://$bucket/releases/$name.tgz" --region af-south-1 $profile
rm "/tmp/$name.tgz"
echo "Uploaded. On the server run:  sudo phase2-deploy s3://$bucket/releases/$name.tgz"
