# CasinoMDG / Kajitik — instructions for development agents

These instructions apply to the whole repository. Read [CONTRIBUTING.md](CONTRIBUTING.md),
[docs/ENGINEERING-WORKFLOW.md](docs/ENGINEERING-WORKFLOW.md) and the relevant
component code and tests before editing.

## Standing operator authorization

As explicitly directed on 2026-12-04, continue approved Kajitik repository
implementation across sessions without requesting repeated intermediate approval.
Create branches, commits, pull requests and fixes, and merge qualified changes
within available permissions. Continue independent work while CI is pending.
This does not waive required checks, repository permissions or the separate
deployment authorization below. Re-read current state at every resumption.

## Non-negotiable workflow

- Start from current `master` or the explicitly assigned active PR branch. Check
  its head SHA, open issues, PR status and CI evidence before changing anything.
  Never overwrite another contributor's uncommitted work.
- Define one coherent acceptance scope and its failure cases before implementation.
  Update affected tests in the same change, including existing browser journeys.
- Prepare edits locally or as an atomic Git tree. Do not publish file-by-file
  intermediate states, especially a manifest without its lockfile.
- Run the relevant `bash scripts/check-local.sh <scope>` checks before pushing,
  plus integration/E2E checks for affected behavior. Format with the actual
  project tools, not guessed formatting. If runtime or dependencies are
  unavailable, state exactly what could not run; use a coherent PR and CI
  diagnostics instead of pretending checks passed.
- Read failed job logs, identify the first actionable error, fix all affected
  files in one coherent revision. Do not retry deterministic failures unchanged.
- Require all ten configured CI jobs to pass for the exact PR head before merge;
  inspect the current base and head again. Use a squash merge where appropriate,
  then verify the CI for the actual resulting `master` commit.
- Never weaken tests, skip security scans, hide exit codes or delete historical
  failures to manufacture a green pipeline. Existing advisory mypy and coverage
  steps do not constitute type or coverage gates.
- Report status precisely: planned, committed, CI pending, CI passed, merged,
  deployed, operationally verified. Provide commit SHA, PR and run links, test
  scope, blockers and remaining work. No unsupported completion claims.

## Production and safety

- Deployment is explicitly out of scope until the operator provides a new
  target and separate deployment instructions. Focus on repository implementation,
  isolated CI containers and test databases. Do not contact or modify live hosts.
- Preserve existing secrets, data, volumes, backups and unrelated applications.
  Do not execute tests against production data, expose credentials, disable
  security controls, bypass OTP for existing accounts, or enable real money.
- Use documented production preflight, backup, smoke and recovery steps.
  Do not deploy an unvalidated SHA. Never perform destructive restore or
  volume removal as routine recovery. See docs/PRODUCTION-TUNNEL.md.
