#!/bin/sh
# Local-only gate. Uses installed Node/npm/git; never installs or accesses remotes.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
printf 'Local verification revision: '
git rev-parse HEAD
git status --short
node --version
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) { throw Error("Node >=22 required; no install attempted"); }'
npm test
npm run build
git diff --check
git diff --cached --check
printf '%s\n' 'Local Node tests, static build and whitespace checks passed.'
printf '%s\n' 'Browser/hosted checks, vulnerability scanning, licence scanning and SBOM tooling: not run by this gate.'
