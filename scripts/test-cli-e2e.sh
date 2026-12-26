#!/usr/bin/env bash
# Builds tm and runs apps/web/test/cli-e2e against a local Worker.
# Not part of CI or the git hooks. See docs/web-e2e-strategy.md.
set -euo pipefail

cd "$(dirname "$0")/.."
cargo build --manifest-path apps/cli/Cargo.toml
cd apps/web
exec bunx playwright test -c playwright.cli-e2e.config.ts "$@"
