#!/usr/bin/env bash
# Non-deploying checks. Run from any directory with development tools installed.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
scope="${1:-all}"
PYTHON="${PYTHON:-python3}"
# Never load or source production secrets. Django database tests are deliberately
# separate: execute them only in a disposable development/test database.
prettier_check() (
  cd "$ROOT/frontend"
  [[ -x node_modules/.bin/prettier ]] || { echo "Run npm ci in frontend first" >&2; exit 1; }
  local list
  list="$(mktemp)"
  trap 'rm -f "$list"' EXIT
  if node_modules/.bin/prettier --list-different "src/**/*.{ts,tsx,css}" >"$list"; then
    echo "PASS: Prettier"
  else
    cat "$list"
    while IFS= read -r file; do
      [[ -f "$file" ]] || continue
      node_modules/.bin/prettier "$file" | diff -u "$file" - || true
    done <"$list"
    return 1
  fi
)
backend() (
  cd "$ROOT/backend"
  "$PYTHON" -m black --check --diff .
  "$PYTHON" -m isort --check-only .
  "$PYTHON" -m flake8 . --max-line-length=100 --exclude=migrations,__pycache__
)
frontend() (
  cd "$ROOT/frontend"
  npm run lint
  prettier_check
  npm test
  npm run build
  npm audit --omit=dev
)
engine() (
  cd "$ROOT/game-engine"
  go vet ./...
  go test -race ./...
)
ops() (
  cd "$ROOT"
  git diff --check
  git diff --cached --check
  for script in scripts/production-*.sh scripts/check-local.sh scripts/test-production-ingress.sh; do
    bash -n "$script"
  done
  "$PYTHON" -m unittest discover -s scripts -p 'test_production_preflight.py'
  "$PYTHON" -m unittest discover -s scripts -p 'test_staging_environment.py'
  node --test scripts/staging-live-acceptance.test.mjs
)
case "$scope" in
  prettier) prettier_check ;;
  backend) backend ;;
  frontend) frontend ;;
  engine) engine ;;
  ops) ops ;;
  all) ops; backend; frontend; engine ;;
  *) echo "Usage: bash scripts/check-local.sh [all|backend|frontend|engine|ops|prettier]" >&2; exit 2 ;;
esac
echo "PASS: requested local scope: $scope (not full CI or production acceptance)"
