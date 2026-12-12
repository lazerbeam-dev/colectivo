#!/usr/bin/env bash
# Builds what Cloudflare Pages serves: the statement page at / and the map at /map/.
# Output: ./deploy   (then: npx wrangler pages deploy deploy --project-name lasrutas)
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf deploy dist
PUBLIC_PATH=/map/ npx vue-cli-service build
mkdir -p deploy
cp -r site/. deploy/
cp -r dist deploy/map
cp public/favicon.ico deploy/favicon.ico
rm -rf dist
echo "built ./deploy"
