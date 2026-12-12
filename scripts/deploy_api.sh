#!/usr/bin/env bash
# Ships the API to the server (ssh host alias "lasrutas") and restarts it.
# Rider data in /opt/lasrutas/data is never touched; the route list only seeds an empty one.
set -euo pipefail
cd "$(dirname "$0")/.."
rsync -az --delete --exclude-from=.dockerignore \
  --include='server.js' --include='planner.js' --include='contributions.js' --include='repo.js' --include='repo-file.js' \
  --include='package.json' --include='package-lock.json' --include='Dockerfile' --include='.dockerignore' \
  --include='scripts/' --include='scripts/start.sh' --include='data/' --include='data/routes.json' \
  --exclude='*' ./ lasrutas:/opt/lasrutas/app/
scp -q deploy-compose.yml lasrutas:/opt/lasrutas/compose.yml
ssh lasrutas 'cd /opt/lasrutas && mkdir -p data &&
  { [ -f .env ] || printf "NODE_ENV=production\nJWS_SECRET=%s\n" "$(openssl rand -hex 32)" > .env; chmod 600 .env; } &&
  docker compose up -d --build 2>&1 | tail -3 && sleep 3 && curl -s -o /dev/null -w "API: %{http_code}\n" localhost:8000/getRoutes'
