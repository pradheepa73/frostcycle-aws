#!/usr/bin/env bash
# Generates the CloudFront->API origin secret once, then deploys.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .origin-secret ] || openssl rand -hex 24 > .origin-secret
chmod 600 .origin-secret
npm run build:site
npx cdk deploy -c originSecret="$(cat .origin-secret)" "$@"
