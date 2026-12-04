#!/usr/bin/env bash
# Deploy event-app-api on the shared EC2 box. Run from ~/event-app/backend (or from the CI runner).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "backend/.env is missing"; exit 1; }
git pull --ff-only
npm ci --omit=dev
npx prisma generate
# dbSetup builds DATABASE_URL from the DB_* settings, runs `prisma db push` (no --accept-data-loss:
# a destructive change stops the deploy) and seeds base data without touching existing rows.
node src/scripts/dbSetup.js
if pm2 describe event-app-api >/dev/null 2>&1; then pm2 reload event-app-api --update-env; else pm2 start deploy/ecosystem.config.js; fi
pm2 save
sleep 3
curl -fsS http://127.0.0.1:4300/health && echo
curl -s http://127.0.0.1:4300/health/ready && echo
