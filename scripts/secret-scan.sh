#!/usr/bin/env bash
# Aevora secret scanner (PROMPT 10) — greps tracked source for common secret
# patterns. This is a first-pass heuristic; CI-grade scanning (gitleaks) is the
# roadmap. Exits nonzero when a likely secret is found.
set -u

cd "$(dirname "$0")/.." || exit 1

# Patterns: provider API keys, AWS access keys, GitHub tokens, Slack tokens,
# Google API keys, private keys, and generic assignment of long secrets.
PATTERNS=(
  'sk-[A-Za-z0-9]{20,}'
  'AKIA[0-9A-Z]{16}'
  'ghp_[A-Za-z0-9]{20,}'
  'xox[baprs]-[A-Za-z0-9-]{10,}'
  'AIza[0-9A-Za-z_-]{30,}'
  '-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY'
  'eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.'
  'password[[:space:]]*=[[:space:]]*[^[:space:]]{12,}'
  'secret[[:space:]]*=[[:space:]]*[^[:space:]]{16,}'
  'api[_-]?key[[:space:]]*=[[:space:]]*[^[:space:]]{16,}'
)

FILES=$(git ls-files -- 'apps/*' 'packages/*' 'services/*' 'deploy/*' 'infrastructure/*' '*.yml' '*.yaml' '*.ts' '*.tsx' '*.js' '*.json' 2>/dev/null | grep -vE 'pnpm-lock|package-lock|\.svg$' | head -500)

found=0
for pattern in "${PATTERNS[@]}"; do
  matches=$(echo "$FILES" | xargs grep -nE "$pattern" 2>/dev/null | grep -v 'secret-scan.sh')
  if [ -n "$matches" ]; then
    echo "== pattern: $pattern"
    echo "$matches" | head -10
    found=1
  fi
done

if [ "$found" -eq 0 ]; then
  echo "OK: no obvious secrets found."
fi
exit $found
