# Cloudflare Hosted Deployment

Self-hosted build, update, and delete steps are in [cloudflare-cf.md](cloudflare-cf.md). This reference covers hosted continuous deployment and local Access verification.

## Hosted Continuous Deployment

The non-secret **build/process** variables `CONTROL_PLANE_SERVICE`, `CLOUDFLARE_D1_DATABASE_ID`, and `CLOUDFLARE_OAUTH_KV_NAMESPACE_ID` select the hosted backend and existing account resources for normal `deploy:worker` and `deploy:upload` commands. They are not runtime secrets, and no provider credentials belong in the app's build environment. The deploy wrapper copies the selected base config, preserves resource bindings and paths, fills the existing `DB` and `OAUTH_KV` binding IDs, adds `CONTROL_PLANE`, `ENTITLEMENT_MODE`, and `HOSTED_DEPLOYMENT=true`, and removes its temporary config on completion or failure. Existing self-hosted config remains unchanged when the hosted variables are omitted.

A hosted deploy also sets [`placement.region`](https://developers.cloudflare.com/workers/configuration/placement/) to `aws:ap-northeast-1`, because the official database is in APAC. The `cf-placement` response header shows where the Worker ran: `remote-<colo>` when it was moved, `local-<colo>` when it ran where the request arrived. A self-hosted config gets no placement.

The build variable `DEPLOY_ENTITLEMENT_MODE` selects billing for a hosted deploy: unset means `control-plane`, `unlimited` removes all billing limits, and any other value fails the deploy. Change it in the Workers Builds build variables and redeploy. `HOSTED_DEPLOYMENT` stays `true` in both modes, so registration without Turnstile keys and artifact preview without a content origin remain closed. Projects created while unlimited have no subscription, so switching back to `control-plane` can change whether they are writable and how creation behaves; review them first.

### Before switching a hosted deploy to `unlimited`

While unlimited, the app never calls the billing provider: deleting a project does not cancel its subscription, the account page cannot open the customer portal, and the recovery jobs for creation and deletion stop. Anything still billing keeps billing. Do all of the following before setting the variable, and do not switch if one cannot be met:

1. Stop new purchases in the Control Plane (`CHECKOUT_ENABLED=false`).
2. In Stripe, confirm that no subscription is active, trialing, past due, or otherwise able to charge (cancel the ones that are), and that no Checkout Session is still open (expire them).
3. Confirm that these queries on the app database return no rows. If one does, let the hourly recovery finish it while still on `control-plane` ([recovery runbook](../../../../docs/project-recovery-runbook.md)).

```sql
SELECT project_id FROM project_creation_requests WHERE status = 'pending' OR outcome_notified = 0;
SELECT project_id FROM project_deletion_requests;
SELECT project_id FROM project_ownership_transfers WHERE status = 'pending' OR outcome_notified = 0;
```

For a separately named hosted Worker, set `DEPLOY_WORKER_NAME`, `DEPLOY_D1_DATABASE_NAME`, `DEPLOY_STORY_ATTACHMENTS_BUCKET`, `DEPLOY_USER_AVATARS_BUCKET`, and `DEPLOY_ARTIFACTS_BUCKET` together with the three hosted variables. All must identify the same environment. This makes the Worker name, D1 name and ID, KV ID, R2 buckets, and rate limiter namespaces explicit instead of using the tracked production defaults. The generated configuration disables both `workers.dev` and its Preview URLs; provision and protect custom domains separately. Review the dry-run output before enabling automated deployments.

The Preview build can run `bun scripts/preview-cloudflare.ts` with `PREVIEW_WORKER_NAME`, `PREVIEW_D1_DATABASE_NAME`, `PREVIEW_D1_DATABASE_ID`, `PREVIEW_OAUTH_KV_NAMESPACE_ID`, `PREVIEW_STORY_ATTACHMENTS_BUCKET`, `PREVIEW_USER_AVATARS_BUCKET`, and `PREVIEW_ARTIFACTS_BUCKET`. These resources are shared between Previews; migrate the Preview database before deploying a branch that requires a newer schema, and consider other branches that share it. Preview Base secrets are inherited, so remove any unwanted service bindings from Preview Base before enabling builds. Preview URLs require their own Access protection.

Onboarding uses Cloudflare Turnstile ([ADR-0011](../../../../docs/adr/adr-0011-open-registration-free-plan.md)). Set `TURNSTILE_SITE_KEY` as a Worker variable and `TURNSTILE_SECRET_KEY` as a Worker secret, and allow `challenges.cloudflare.com` for the widget (the app already sends the matching CSP). With `HOSTED_DEPLOYMENT=true`, onboarding is refused until both are set. Self-hosted deployments without it may leave them unset and skip the challenge. Optionally set `TERMS_URL` and `PRIVACY_URL` Worker variables; the onboarding screen links to them, and the acceptance time and terms version are stored on the `users` row.

The backend's destination URLs return to the request origin, which must equal the origin the backend allows (`HOSTED_APP_ORIGIN` for the Control Plane).

For official production, select `tatsumaki-control-plane-production`; never select the staging backend. In Cloudflare Workers Builds for the production app, add all three variables under **Build variables and secrets**, using the IDs of the existing production D1 database and OAuth KV namespace. Keep using the package deploy commands. A direct `wrangler deploy` bypasses this selection. Runtime dashboard Variables alone do not configure the build. Do not enable production build variables for unrelated preview branches. Never commit these account-specific IDs.

From the repository root, build and inspect without remote migration or deployment:

```bash
bun run build:web
CLOUDFLARE_D1_DATABASE_ID=<production-d1-id> \
CLOUDFLARE_OAUTH_KV_NAMESPACE_ID=<production-kv-id> \
CONTROL_PLANE_SERVICE=tatsumaki-control-plane-production \
bun apps/web/scripts/deploy-cloudflare.ts deploy --dry-run
```

After checking the Worker name and every resource binding, run the same command without `--dry-run`. For an existing installation with locally maintained resource IDs, add `--config /absolute/path/to/wrangler.toml` (or a `.json` config). Relative paths in that config are preserved. Do not commit account-specific IDs. Named-environment flags are intentionally not forwarded: supply a base config for the exact deployment target.

Actual deploy applies D1 migrations before publishing; upload only creates a Worker version. Dry-run uses Wrangler's bundle validation for both modes and never migrates or uploads. A failed migration prevents deployment. Preserve the active Worker Version as a rollback reference before production changes, and verify the deployed Service Binding followed by the Access-authenticated `/api/usage/mode` response.

## Local Access Verification

Normal local development uses `apps/web/wrangler.dev.toml`, including `DEV_AUTH_EMAIL = "dev@localhost.test"`.

Use `docs/local-cloudflare-access-setup.md` only when the user wants to verify the real Cloudflare Access login flow against a local `wrangler dev` server through Cloudflare Tunnel.

## Rate limiting

Registration (`POST /api/onboarding`) and API key issuance are rate-limited only when the optional `ONBOARDING_RATE_LIMITER` / `API_KEY_RATE_LIMITER` / `OAUTH_REGISTER_RATE_LIMITER` (anonymous `POST /oauth/register`, per IP) Rate Limiting bindings exist ([ADR-0011](../../../../docs/adr/adr-0011-open-registration-free-plan.md)). Self-hosted deployments leave them unbound; the official hosted deploy adds them in `apps/web/scripts/deploy-config.ts`, and exceeded limits return HTTP 429 with `code: "RATE_LIMITED"`.
