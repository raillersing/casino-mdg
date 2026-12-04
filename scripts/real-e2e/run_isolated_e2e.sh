#!/usr/bin/env bash
# Reproducible isolated real-stack multi-session verification harness.
# Spins up ephemeral PostgreSQL 15, Redis 7, Django backend, Go game-engine,
# and a production frontend/dist proxy, executes real Playwright multi-session
# scenarios with zero mocks, writes a sanitized JSON report (no tokens/secrets/PII),
# and cleans up every container, network, and background process on exit.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
REPORT_PATH="${E2E_REPORT_PATH:-${REPO_DIR}/docs/real-e2e-results-latest.json}"

rand_secret() {
  python3 -c 'import secrets; print(secrets.token_hex(24))'
}

# Never run with an inherited production settings module or remote database.
export DJANGO_SETTINGS_MODULE="config.settings"
export DEBUG="True"
export ALLOWED_HOSTS="127.0.0.1,localhost,host.docker.internal"
export DB_ENGINE="django.db.backends.postgresql"
export DB_NAME="casino_audit_e2e"
export DB_USER="audit_user"
export DB_PASSWORD="$(rand_secret)"
export DB_HOST="127.0.0.1"
export DB_PORT="15439"
export REDIS_URL="redis://127.0.0.1:16379/0"
export DJANGO_SECRET_KEY="$(rand_secret)"
export JWT_SECRET="$(rand_secret)"
export GAME_ENGINE_BOT_SECRET="$(rand_secret)"
export GAME_ENGINE_RESULT_SECRET="$(rand_secret)"
export GAME_ENGINE_INTERNAL_URL="http://127.0.0.1:18080"
export GAME_ENGINE_WS_URL="ws://127.0.0.1:18090/ws"
export CORS_ALLOWED_ORIGINS="http://127.0.0.1:18090"

DJANGO_PID=""
PROXY_PID=""
ENGINE_IMAGE="casino-audit-engine:ephemeral"

cleanup() {
  set +e
  [ -n "${PROXY_PID}" ] && kill "${PROXY_PID}" 2>/dev/null
  [ -n "${DJANGO_PID}" ] && kill "${DJANGO_PID}" 2>/dev/null
  docker rm -f casino-audit-engine casino-audit-pg casino-audit-redis >/dev/null 2>&1
  docker network rm casino-audit-e2e-net >/dev/null 2>&1
  docker rmi "${ENGINE_IMAGE}" >/dev/null 2>&1
  rm -f /tmp/casino_audit_django.log /tmp/casino_audit_proxy.log
}
trap cleanup EXIT

echo "[1/7] Building ephemeral Go game-engine image from current repository..."
docker build -q -t "${ENGINE_IMAGE}" "${REPO_DIR}/game-engine" >/dev/null

echo "[2/7] Starting isolated Postgres (15439) and Redis (16379)..."
docker rm -f casino-audit-engine casino-audit-pg casino-audit-redis >/dev/null 2>&1 || true
docker network rm casino-audit-e2e-net >/dev/null 2>&1 || true
docker network create casino-audit-e2e-net >/dev/null

docker run -d --name casino-audit-pg --network casino-audit-e2e-net \
  -p 127.0.0.1:15439:5432 \
  -e POSTGRES_DB="${DB_NAME}" \
  -e POSTGRES_USER="${DB_USER}" \
  -e POSTGRES_PASSWORD="${DB_PASSWORD}" \
  postgres:15-alpine >/dev/null

docker run -d --name casino-audit-redis --network casino-audit-e2e-net \
  -p 127.0.0.1:16379:6379 \
  redis:7-alpine >/dev/null

for i in $(seq 1 40); do
  if docker exec -e PGPASSWORD="${DB_PASSWORD}" casino-audit-pg psql -h 127.0.0.1 -U "${DB_USER}" -d "${DB_NAME}" -c "SELECT 1" >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
docker exec -e PGPASSWORD="${DB_PASSWORD}" casino-audit-pg psql -h 127.0.0.1 -U "${DB_USER}" -d "${DB_NAME}" -c "SELECT 1" >/dev/null

echo "[3/7] Running Django migrations and seeding 5 isolated test accounts..."
cd "${REPO_DIR}/backend"
.venv/bin/python manage.py migrate --noinput >/dev/null

E2E_TOKENS_JSON=$(.venv/bin/python - <<'PY'
import json, os, django
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django.setup()
from apps.accounts.models import User
from apps.accounts.authentication import encode_token
from apps.wallet.models import LedgerAccount

accounts = []
specs = [
    ("e2e1@audit.local", "+261340000101", "Player1", 100000),
    ("e2e2@audit.local", "+261340000102", "Player2", 100000),
    ("e2e3@audit.local", "+261340000103", "Player3", 100000),
    ("e2e4@audit.local", "+261340000104", "Player4", 100000),
    ("e2e5@audit.local", "+261340000105", "LowBal", 2000),
]
for email, phone, name, mga in specs:
    user = User.objects.create_user(email=email, phone=phone, display_name=name)
    LedgerAccount.objects.create(user=user, account_type="player", currency_code="MGA", balance=mga)
    LedgerAccount.objects.create(user=user, account_type="player", currency_code="SIM", balance=10000)
    accounts.append({
        "access": encode_token(user, "access", 3600),
        "refresh": encode_token(user, "refresh", 86400),
    })
print(json.dumps(accounts))
PY
)
export E2E_TOKENS_JSON

echo "[4/7] Starting isolated Django backend on 0.0.0.0:18001..."
.venv/bin/python manage.py runserver 0.0.0.0:18001 --noreload >/tmp/casino_audit_django.log 2>&1 &
DJANGO_PID=$!
for i in $(seq 1 40); do
  if curl -sf http://127.0.0.1:18001/api/v1/games/table-capabilities/ >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
curl -sf http://127.0.0.1:18001/api/v1/games/table-capabilities/ >/dev/null

echo "[5/7] Starting isolated Go game-engine on 127.0.0.1:18080..."
docker run -d --name casino-audit-engine --network casino-audit-e2e-net \
  -p 127.0.0.1:18080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -e GAME_ENGINE_ADDR=":8080" \
  -e BACKEND_INTERNAL_URL="http://host.docker.internal:18001" \
  -e REDIS_URL="redis://casino-audit-redis:6379/0" \
  -e JWT_SECRET="${JWT_SECRET}" \
  -e GAME_ENGINE_BOT_SECRET="${GAME_ENGINE_BOT_SECRET}" \
  -e GAME_ENGINE_RESULT_SECRET="${GAME_ENGINE_RESULT_SECRET}" \
  "${ENGINE_IMAGE}" >/dev/null

for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:18080/health >/dev/null 2>&1 || curl -sf http://127.0.0.1:18080/healthz >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
curl -sf http://127.0.0.1:18080/health >/dev/null 2>&1 || curl -sf http://127.0.0.1:18080/healthz >/dev/null

echo "[6/7] Starting prod_proxy.mjs on 127.0.0.1:18090 serving frontend/dist..."
cd "${REPO_DIR}"
DIST_DIR="${REPO_DIR}/frontend/dist" API_PORT=18001 ENGINE_PORT=18080 LISTEN_PORT=18090 \
  node "${SCRIPT_DIR}/prod_proxy.mjs" >/tmp/casino_audit_proxy.log 2>&1 &
PROXY_PID=$!
for i in $(seq 1 20); do
  if curl -sf http://127.0.0.1:18090/ >/dev/null 2>&1; then
    break
  fi
  sleep 0.5
done
curl -sf http://127.0.0.1:18090/ >/dev/null

echo "[7/7] Running real-stack multi-session Playwright E2E scenarios..."
COMMIT_SHA="$(git rev-parse HEAD)"
if [ -n "$(git status --porcelain)" ]; then
  COMMIT_SHA="${COMMIT_SHA}-dirty"
fi
E2E_BASE_URL="http://127.0.0.1:18090" \
E2E_COMMIT="${COMMIT_SHA}" \
E2E_REPORT_PATH="${REPORT_PATH}" \
  node "${SCRIPT_DIR}/run_real_multiplayer_e2e.mjs"
