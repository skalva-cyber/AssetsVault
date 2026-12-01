#!/usr/bin/env bash
# Full verification run: type-check, unit + acceptance tests, RLS on Postgres, web build, browser E2E.
# Usage: scripts/test-all.sh [runs]   (default 1). Writes a summary to test-results/.
set -uo pipefail
cd "$(dirname "$0")/.."
RUNS=${1:-1}
mkdir -p test-results
SUMMARY=test-results/summary.md
echo "# AssetsVault test runs ($(date -u +%Y-%m-%dT%H:%MZ))" > "$SUMMARY"
echo "" >> "$SUMMARY"
echo "| Run | Type-check | Jest (unit + acceptance) | RLS on Postgres | Web build | Browser E2E | Duration |" >> "$SUMMARY"
echo "|---|---|---|---|---|---|---|" >> "$SUMMARY"
ALL_OK=0
for i in $(seq 1 "$RUNS"); do
  start=$(date +%s)
  LOG=test-results/run-$i.log
  : > "$LOG"
  echo "== Run $i ==" | tee -a "$LOG"
  if npx tsc --noEmit >>"$LOG" 2>&1; then tc="✅ pass"; else tc="❌ fail"; ALL_OK=1; fi
  npx jest --ci >>"$LOG" 2>&1; jr=$?
  jl=$(grep -E "^Tests:" "$LOG" | tail -1 | sed 's/Tests: *//')
  if [ $jr -eq 0 ]; then jest="✅ $jl"; else jest="❌ $jl"; ALL_OK=1; fi
  bash supabase/tests/run_rls_tests.sh >>"$LOG" 2>&1; rr=$?
  rp=$(grep -c "NOTICE:  PASS" "$LOG")
  if [ $rr -eq 0 ] && grep -q "ALL RLS TESTS PASSED" "$LOG"; then rls="✅ $rp/4 suites (26 checks)"; else rls="❌ fail"; ALL_OK=1; fi
  if npx expo export --platform web --output-dir dist >>"$LOG" 2>&1 && node scripts/make-pwa.mjs dist >>"$LOG" 2>&1; then wb="✅ pass"; else wb="❌ fail"; ALL_OK=1; fi
  node e2e/run.mjs >>"$LOG" 2>&1; er=$?
  el=$(grep -E "^E2E:" "$LOG" | tail -1 | sed 's/  (artifacts.*//; s/E2E: //')
  if [ $er -eq 0 ]; then e2e="✅ $el"; else e2e="❌ $el"; ALL_OK=1; fi
  dur=$(( $(date +%s) - start ))
  echo "| $i | $tc | $jest | $rls | $wb | $e2e | ${dur}s |" >> "$SUMMARY"
  echo "Run $i: typecheck=$tc jest=$jest rls=$rls build=$wb e2e=$e2e (${dur}s)"
done
exit $ALL_OK
