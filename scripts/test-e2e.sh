#!/usr/bin/env bash
# Builds tm and runs apps/e2e (the `e2e` library) against a local Worker.
# Not part of CI or the git hooks. See docs/web-e2e-strategy.md.
set -euo pipefail

cd "$(dirname "$0")/.."
cargo build --manifest-path apps/cli/Cargo.toml
cd apps/e2e
bun install --frozen-lockfile
export E2E_TELEMETRY_DISABLED=1
# The package's `e2e` command runs on Node, which it needs at 22.22.3 or later.
exec bun run e2e run "$@"
