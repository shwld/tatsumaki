# tatsumaki

[Japanese README](README.ja.md)

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/shwld/tatsumaki/badge)](https://scorecard.dev/viewer/?uri=github.com/shwld/tatsumaki)

tatsumaki is an agile project management tool for small Scrum teams that want a fast, story-centered workflow with point estimation, velocity tracking, and backlog forecasting.

The project is inspired by the workflow strengths of Pivotal Tracker, while being built as self-hostable open source software for modern web, CLI, and automation workflows.

![Current and Backlog story panels](docs/images/readme/en/stories.png)

## Features

- Manage features, bugs, chores, and releases in Icebox, Current, and Backlog panels, with Pivotal Tracker-style status transitions.
- Plan iterations, track velocity with burndown and burnup charts, and forecast the backlog from team velocity.
- Estimate together with planning poker.
- Lay out epics on a timeline and plan releases with story maps.
- Publish built static sites as project [artifacts](#artifacts).
- Operate from the [`tm` CLI](apps/cli/README.md) or an MCP client, and connect [coding agents](#coding-agents).
- Use the web UI in Japanese or English.

## Current Status

tatsumaki is pre-1.0 software. It is suitable for evaluation, local development, and early self-hosted use, but deployment and operations still expect familiarity with Cloudflare Workers, D1, KV, R2, and Cloudflare Access.

## Screenshots

### Velocity

![Velocity dashboard with a burndown chart](docs/images/readme/en/velocity.png)

### Epics

![Epic timeline](docs/images/readme/en/epics.png)

### Story map

![Story map with activities, tasks, and release slices](docs/images/readme/en/story-map.png)

## Tech Stack

- **Web**: React
- **API**: Cloudflare Workers, D1, KV, R2, and Durable Objects
- **CLI**: `tm` command (Rust)
- **Desktop**: Electron viewer shell + CLI refetch IPC

Desktop implementation guide: [docs/desktop-app.md](docs/desktop-app.md)

## Quick Start

```bash
bash .claude/skills/self-hosting-setup/scripts/safe-local-setup.sh
bun run dev
```

Open `http://localhost:8787`. Local development uses `apps/web/wrangler.dev.toml`, including local dev auth as `dev@localhost.test`.

For an agent-guided setup from local first run through Cloudflare self-hosting readiness, use the repository skill `self-hosting-setup`.

## Self-Hosting

Log in to `cf` (Cloudflare's CLI) and have a coding agent use the `self-hosting-setup` skill. No API token is needed. The agent runs each mutating command one at a time, after showing what will happen, the command, and how to undo it, and getting your permission.

You need:

- Node.js, `npm install --global cf`, and `cf auth login`
- A Cloudflare account with Zero Trust and a Workers subdomain enabled
- The email addresses or email domain to allow through Access

The steps create the Worker, D1, KV, three R2 buckets, Durable Objects, the Cloudflare Access application, and a second application that bypasses only `/artifact-content/*`. The same skill updates and deletes an installation. Custom domains, and serving artifact content from a separate registrable domain (recommended for public deployments, ADR-0012), are supported. See [the detailed steps](.claude/skills/self-hosting-setup/references/cloudflare-cf.md).

## Deployment Configuration

Update an installation built with the steps above with the same skill (`cf`). Do not use `bun run deploy:web` for it: that deploys the `wrangler.toml` settings, not your prefix and domains.

`apps/web/wrangler.toml` is the public reference configuration for manual deploys. It contains no account-specific IDs or secrets. `bun run deploy:web` applies production D1 migrations before publishing and preserves dashboard-managed variables.

For hosted continuous deployment, set the non-secret build environment variables `CONTROL_PLANE_SERVICE`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_OAUTH_KV_NAMESPACE_ID`. Both `deploy:worker` and `deploy:upload` generate a temporary config with the hosted resource IDs, the `CONTROL_PLANE` Service Binding, `ENTITLEMENT_MODE`, and `HOSTED_DEPLOYMENT=true`. `ENTITLEMENT_MODE` is `control-plane` unless the build variable `DEPLOY_ENTITLEMENT_MODE=unlimited` turns billing limits off; change it in the Workers Builds build variables and redeploy, after the [checks before switching](.claude/skills/self-hosting-setup/references/cloudflare-self-hosting.md#before-switching-a-hosted-deploy-to-unlimited). Account-specific IDs remain outside Git, and omitted hosted values keep the base self-hosted config unchanged. See the [deployment reference](.claude/skills/self-hosting-setup/references/cloudflare-self-hosting.md#hosted-continuous-deployment) for preflight and Cloudflare Builds settings.

References:

- [cf CLI](https://developers.cloudflare.com/cf/)
- [cloudflare.config.ts](https://developers.cloudflare.com/cf/projects/cloudflare-config/)
- [Cloudflare Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)

## Artifacts

An artifact is a project-scoped snapshot of a built static site (HTML, CSS, JavaScript, images, fonts) that project members open in tatsumaki. It is published only with the CLI; the Web lists and previews it read-only.

Put a `tatsumaki-artifact.json` in the build directory:

```json
{ "schemaVersion": 1, "entrypoint": "index.html", "exclude": ["**/*.map"] }
```

```bash
tm artifact create --project <project> --title "Release report" --path ./dist
tm artifact update <artifact-id> --project <project> --path ./dist --base-version 1
tm artifact download <artifact-id> --project <project> --version 1 --out ./restored
```

- `--project` can be omitted: it falls back to `TATSUMAKI_PROJECT_ID`, then `project_id` in the nearest `tatsumaki.toml` (see `apps/cli/README.md`).
- Every update is an immutable version with a fixed URL (`/projects/<project>/artifacts/<id>/versions/<n>`) and a latest URL. Sending an identical tree is a no-op; changing the title or archiving does not create a version.
- An update needs `--base-version`. If a newer version exists it fails with a conflict instead of overwriting it; there is no force option and no rollback command (download the old version and update from it).
- The CLI rejects the whole upload for sensitive files (`.git`, `.env*`, keys, certificates, credential-like files), symlinks and unsafe paths. Limits: 50 MiB in total, 25 MiB per file, 1,000 files.
- The page is untrusted and runs in an isolated sandbox with no network access (`connect-src none`), cookies, storage, popups or downloads. Clipboard behavior varies by browser: Playwright Firefox and WebKit allow `writeText()` after a click inside the page; real Safari has not been tested. Reading clipboard data may also be possible through the browser's native paste confirmation and is not covered by this test. Use relative asset paths and hash routing (`#/route`), because a version is served under a signed token path; external CDNs, remote images and web fonts do not load.
- Owners and members can publish; viewers can read and download. Project API keys use the `artifact:read` and `artifact:write` scopes.
- Previews need a browser that sends `Sec-Fetch-Dest`; Safari older than 16.4 cannot render them. The sandbox is tested in Chromium, Firefox and WebKit. In Safari, an endless loop in an artifact can freeze the viewer's tab even with a separate content site.

## Coding Agents

The plugins teach an agent to work with tatsumaki projects and stories through the `tm` CLI.

Claude Code:

```bash
claude plugin marketplace add shwld/tatsumaki
claude plugin install tatsumaki@tatsumaki
```

Codex:

```bash
codex plugin marketplace add shwld/tatsumaki
codex plugin add tatsumaki@tatsumaki
```

For Cursor and details, see [docs/agent-integrations.md](docs/agent-integrations.md). The MCP server is served at `/programmatic-api/mcp` on your deployment and authenticates with OAuth. For how the story and label tools map to the CLI, see [docs/mcp-story-label-tools.md](docs/mcp-story-label-tools.md); for story maps, see [docs/mcp-story-map-tools.md](docs/mcp-story-map-tools.md); for artifacts, see [docs/mcp-artifact-tools.md](docs/mcp-artifact-tools.md); for login, configuration, updates and local files, see [docs/mcp-local-operations.md](docs/mcp-local-operations.md) (all Japanese).

## Target Users

tatsumaki is built for Scrum teams practicing agile development.

---

## Development Setup

### Initial Setup

```bash
# 1. Install dependencies. This also registers lefthook Git hooks.
bun install

# 2. Confirm lefthook is available.
bunx lefthook run pre-commit
```

> **Note**: `bun install` runs the root `postinstall`, which synchronizes `.agents/skills/*` symlinks into `.claude/skills/*`. Run `bun run agent-skills:sync` only when syncing manually. The lefthook `postinstall` also registers Git hooks, so a manual `bunx lefthook install` is not required.

### Quality Gates

This repository uses **lefthook** Git hooks for quality gates.

| Timing       | Hook           | Checks                                                                                                                                   |
| ------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `git commit` | **pre-commit** | config-guard for protected configuration, secret files, and destructive operations; conditional `lint:custom`; automatic code formatting |
| `git push`   | **pre-push**   | config-guard for pushed diffs, then lint -> openapi-check -> test -> typecheck with fail-fast execution                                  |

### Daily Development Workflow

1. **Edit code** as usual.
2. **Commit** with `git commit`; the pre-commit hook runs automatically.
   - Changes to quality gate configuration files such as `lefthook.yml` and `biome.json` are blocked.
   - Secret files such as `.env`, credentials, and key files are blocked.
   - Diffs containing destructive operations, dangerous deletion, or destructive SQL are blocked.
   - `lint:custom` runs only when staged files match `apps/web/src/domain/**/*.ts(x)`.
   - Staged files are formatted with biome.
3. **Push** with `git push`; the pre-push hook runs automatically.
   - config-guard checks the pushed diff again to prevent pre-commit bypasses.
   - `bun run lint`, `bun run openapi:check`, `bun run test`, and `bun run typecheck` run in order.
   - Pushes are rejected unless every check passes.

### Handling Quality Check Failures

#### If pre-commit fails

```bash
# Formatting failure: stage the automatically fixed files, then commit again.
git add -u
git commit

# config-guard block:
# If the change is valid, follow the exception process in docs/config-guard.md.
```

#### If pre-push fails

```bash
# 1. Check which gate failed in the error output.

# 2. Re-run individual checks to isolate the cause.
bun run typecheck      # TypeScript typecheck
bun run lint           # Static analysis
bun run openapi:check  # OpenAPI drift detection
bun run test           # Tests

# 3. Fix the cause, commit the change, and push again.
git add <fixed-files>
git commit -m "fix: ..."
git push
```

#### If a hook blocks the change

Do not use `--no-verify` with `git commit` or `git push`. If config-guard blocks a valid configuration change, follow the exception process in [docs/config-guard.md](docs/config-guard.md).

### Manual Quality Checks

```bash
bun run typecheck      # TypeScript typecheck (tsc)
bun run lint           # Static analysis (oxlint + project custom lint)
bun run lint:custom    # Project custom lint only
bun run test           # Tests (vitest)
bun run format         # Format all files (biome)
bun run format:staged  # Format staged files only
```

### Local UI Verification Seed Data

When you need enough local D1 data for scroll verification, seed dummy data with:

```bash
# Default: 20 projects x 40 stories each
bun run seed:scroll

# Custom count: 3 projects x 300 stories each
bun run seed:scroll 3 300
```

Re-running the command replaces existing seed data with the `seed-scroll-*` prefix.

See [docs/agent-custom-linter-strategy.md](docs/agent-custom-linter-strategy.md) for the custom linter strategy and operations guide.

## Web E2E Strategy

Web E2E tests should prioritize the **accessibility tree with role/name selectors**, with screenshot assertions used as supporting checks. See the [Web E2E strategy guide](docs/web-e2e-strategy.md) for the policy and for the split between agent-generated tests and deterministic CI execution.

### UI Screenshot Diff Workflow

The `ui-screenshot-diff` job in `.github/workflows/ci.yml` runs on every PR and compares key screen screenshots against baseline images. When a diff exists, the job fails and uploads the comparison output as a `ui-screenshot-diff` artifact containing actual, expected, and diff images.

CI does not update screenshot baselines automatically. Linux CI is the sole screenshot generation and comparison environment; local execution and macOS baselines are not part of this workflow. For intentional UI changes, review the CI artifact's actual images, update the Linux baselines, and rerun CI.

Use the [UI screenshot test operations guide](docs/ui-screenshot-test-guide.md) for the standard failure triage process.

### Screenshot Capture Rules

- UI screenshots use **full page screenshots** by default.
- Playwright tests should use `expect(page).toHaveScreenshot(...)` and keep `expect.toHaveScreenshot.fullPage: true` in `apps/web/playwright.config.ts`.
- New UI screenshot tests must follow this setting and compare full pages.
- Do not resolve screenshot diff failures by deleting or skipping tests. Always isolate and fix the cause.

### Baseline Update Procedure

When a UI change is intentional, inspect the `ui-screenshot-diff` CI artifact, use its reviewed actual images as the updated baselines, commit them, and verify by rerunning CI.

## Sustainability

tatsumaki is developed as open source software. The project is intended to remain self-hostable, while future hosted SaaS offerings may provide managed hosting, operations, backups, updates, and team-oriented convenience features.

If you find tatsumaki useful, you can support ongoing development through GitHub Sponsors.

## Security

Please do not report security vulnerabilities through public GitHub issues. See [SECURITY.md](SECURITY.md) for the private vulnerability reporting process.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) before opening an issue or pull request.

## License

tatsumaki is licensed under the [Apache License 2.0](LICENSE).
