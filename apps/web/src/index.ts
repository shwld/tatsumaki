import type { EmailBinding } from "./infrastructure/email/sign-in-code-senders";
import { WorkerEntrypoint } from "cloudflare:workers";
import {
  OAuthProvider,
  type OAuthHelpers,
} from "@cloudflare/workers-oauth-provider";
import { Hono, type Context } from "hono";
import { recordBurndownSnapshotsAllActiveIterations } from "./application/usecases/burndown-chart";
import { cleanupArtifactsScheduled } from "./presentation/scheduled/cleanup-artifacts";
import { recoverOwnershipTransfersScheduled } from "./presentation/scheduled/recover-ownership-transfers";
import { logUnhandledError } from "./presentation/lib/log-unhandled-error";
import { recoverProjectDeletionsScheduled } from "./presentation/scheduled/recover-project-deletions";
import { sweepUnreferencedObjectsScheduled } from "./presentation/scheduled/sweep-unreferenced-objects";
import { notifyProjectRenamesScheduled } from "./presentation/scheduled/notify-project-renames";
import { recoverProjectCreationsScheduled } from "./presentation/scheduled/recover-project-creations";
import { ensureIterationsForAllProjects } from "./presentation/scheduled/ensure-iterations";
import { captureActorChannel } from "./presentation/middleware/actor-origin";
import { mcpAgentName } from "./presentation/mcp-agent-name";
import { healthRoute } from "./presentation/routes/health";
import { releaseOthersPushBrowser } from "./presentation/middleware/release-push-browser";
import { projectsRoute } from "./presentation/routes/projects";
import { storiesRoute } from "./presentation/routes/stories";
import { projectLabelsRoute } from "./presentation/routes/project-labels";
import { agentDashboardRoute } from "./presentation/routes/agent-dashboard";
import { decisionsRoute } from "./presentation/routes/decisions";
import { myWorkRoute } from "./presentation/routes/my-work";
import { authRoute } from "./presentation/routes/auth";
import { createEpicRoutes } from "./presentation/routes/epics/routes";
import { iterationsRoute } from "./presentation/routes/iterations";
import { mcpRoute } from "./presentation/routes/mcp";
import { cliRoute } from "./presentation/routes/cli";
import { planningPokerRoute } from "./presentation/routes/planning-poker";
import {
  storyMapCommandsRoute,
  storyMapLiveRoute,
} from "./presentation/routes/story-map-live";
import { createStoryMapRoutes } from "./presentation/routes/story-maps";
import { projectHistoryRoute } from "./presentation/routes/project-history";
import { savedFiltersRoute } from "./presentation/routes/saved-filters";
import { projectApiKeysRoute } from "./presentation/routes/project-api-keys";
import {
  pushSubscriptionsRoute,
  pushViewerRoute,
} from "./presentation/routes/push-subscriptions";
import { apiKeyRoute } from "./presentation/routes/api-key";
import { onboardingRoute } from "./presentation/routes/onboarding";
import { usageRoute } from "./presentation/routes/usage";
import { projectCreationRequestsRoute } from "./presentation/routes/project-creation-requests";
import { invitationLinksRoute } from "./presentation/routes/invitation-links";
import { artifactContentRoute } from "./presentation/routes/artifact-content/routes";
import {
  resolveSpaContentOrigin,
  routeByContentHost,
} from "./presentation/artifact-content-host";
import { artifactPreviewTokenRoute } from "./presentation/routes/artifacts/preview-token";
import {
  createArtifactArchiveRoutes,
  createArtifactPinRoutes,
  createArtifactReadRoutes,
} from "./presentation/routes/artifacts/routes";
import { isRateLimited } from "./presentation/rate-limit";
import {
  gtmContainerMeta,
  resolveGtmContainerId,
} from "./presentation/analytics";
import { spaIndexHeaders } from "./presentation/spa-headers";
import { serveLandingPage } from "./presentation/serve-landing-page";
import { PlanningPokerDO } from "./durable-objects/planning-poker-do";
import { StoryMapDO } from "./durable-objects/story-map-do";
import {
  hasOwnSignIn,
  isAccessSignInEnabled,
} from "./presentation/sign-in-config";
import {
  requireAuth,
  resolveCurrentUser,
} from "./presentation/middleware/current-user";
import { logoutRoute, signInRoute } from "./presentation/routes/sign-in";
import {
  getAppEntitlementDenial,
  rejectBlockedUser,
  requireAppEntitlement,
} from "./presentation/middleware/app-entitlement";
import { requireProjectWritable } from "./presentation/middleware/project-write-gate";
import {
  resolveProgrammaticApiKey,
  restrictApiKeyAccess,
  type ApiKeyProps,
} from "./presentation/programmatic-api-key";
import { D1ProjectApiKeyRepository } from "./infrastructure/db/repositories/d1-project-api-key-repository";
import { devAuth } from "./presentation/middleware/dev-auth";
import { rejectCrossOriginWrites } from "./presentation/middleware/same-origin";
import { serverTiming } from "./presentation/middleware/server-timing";
import {
  handleConsentDecision,
  renderConsentPage,
} from "./presentation/oauth-consent";
import { ACCESS_LOGIN_PATH } from "./presentation/cloudflare-access";
import type { CurrentUser } from "./presentation/middleware/access-auth";
import { handleMcpRequest } from "./presentation/routes/mcp";
import type { ControlPlaneRpc } from "./infrastructure/entitlements/control-plane-entitlement-provider";

export type Bindings = {
  DB: D1Database;
  ASSETS: Fetcher;
  STORY_ATTACHMENTS?: R2Bucket;
  USER_AVATARS?: R2Bucket;
  ARTIFACTS?: R2Bucket;
  ARTIFACT_CONTENT_SIGNING_KEY?: string;
  ARTIFACT_CONTENT_SIGNING_KEY_PREVIOUS?: string;
  ARTIFACT_CONTENT_ORIGIN?: string;
  ARTIFACT_APP_ORIGIN?: string;
  OAUTH_KV?: KVNamespace;
  ACCESS_AUD?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_JWKS_JSON?: string;
  DEV_AUTH_EMAIL?: string;
  /** 開発とテストの設定だけ "true"。開発用ログインを使えるようにする。 */
  DEV_LOGIN?: string;
  /** ADR-0023: 自前のセッションの署名鍵。無いとセッションを使わない。 */
  AUTH_SECRET?: string;
  /** "false" で Access JWT の受け付けを止める。 */
  ACCESS_SIGN_IN?: string;
  /** "google" などをカンマで並べる。公式ホスト版は無視して Google だけにする。 */
  AUTH_METHODS?: string;
  /** セルフホストで新規登録を許すメールアドレスか "@ドメイン"。 */
  AUTH_ALLOWED_EMAILS?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** ステージングとプレビューだけ "true"。公式ホスト版でもメールのコードを許す。 */
  AUTH_NONPRODUCTION?: string;
  /** "cloudflare"(既定)か、開発用の "log"。 */
  EMAIL_SENDER?: string;
  EMAIL_FROM?: string;
  /** Cloudflare Email Service の send_email binding。 */
  EMAIL?: EmailBinding;
  PLANNING_POKER_DO: DurableObjectNamespace;
  STORY_MAP_DO: DurableObjectNamespace;
  CONTROL_PLANE?: ControlPlaneRpc;
  ENTITLEMENT_MODE?: string;
  HOSTED_DEPLOYMENT?: string;
  PROJECT_WRITE_ENFORCEMENT?: string;
  TERMS_URL?: string;
  PRIVACY_URL?: string;
  GTM_CONTAINER_ID?: string;
  /** Web Push の VAPID 鍵。どちらかが無いと通知の機能を出さない。 */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** "mailto:" か https の URL。無ければアプリの origin。 */
  VAPID_SUBJECT?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  ONBOARDING_CHALLENGE_BYPASS?: string;
  ONBOARDING_RATE_LIMITER?: RateLimit;
  API_KEY_RATE_LIMITER?: RateLimit;
  OAUTH_REGISTER_RATE_LIMITER?: RateLimit;
};

export type Env = {
  Bindings: Bindings;
};

type OAuthBindings = Bindings & {
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: OAuthHelpers;
};

type OAuthUserProps = {
  id: string;
  email?: string;
  /** Set only for requests authenticated with a project API key. */
  apiKey?: ApiKeyProps;
  /** The OAuth client's self-reported name, saved on consent. Display only. */
  clientName?: string;
};

const app = new Hono<Env>();
const PROGRAMMATIC_API_BASE_PATH = "/programmatic-api";
app.onError(logUnhandledError);

app.use("/invite", async (c, next) => {
  await next();
  c.header("Referrer-Policy", "no-referrer");
});

const api = new Hono<Env>();
api.route("/", healthRoute);
api.route("/identity", signInRoute);

const protectedApi = new Hono<Env>();
protectedApi.use("*", captureActorChannel("web"));
protectedApi.use("*", serverTiming());
protectedApi.use("*", rejectCrossOriginWrites());
protectedApi.use("*", devAuth());
protectedApi.use("*", requireAuth());
protectedApi.use("*", releaseOthersPushBrowser());
// Before the entitlement check: the service worker asks whoever is signed in.
protectedApi.route("/", pushViewerRoute);
protectedApi.use("/onboarding", rejectBlockedUser());
protectedApi.route("/", onboardingRoute);
protectedApi.use("*", requireAppEntitlement());
protectedApi.use("*", requireProjectWritable());
protectedApi.route("/", invitationLinksRoute);
protectedApi.route("/", authRoute);
protectedApi.route("/", projectsRoute);
protectedApi.route("/", storiesRoute);
protectedApi.route("/", projectLabelsRoute);
protectedApi.route("/projects", createEpicRoutes());
protectedApi.route("/", iterationsRoute);
protectedApi.route("/", planningPokerRoute);
protectedApi.route("/", storyMapLiveRoute);
protectedApi.route("/projects", createStoryMapRoutes());
protectedApi.route("/projects", storyMapCommandsRoute);
protectedApi.route("/", projectHistoryRoute);
protectedApi.route("/", savedFiltersRoute);
protectedApi.route("/", myWorkRoute);
protectedApi.route("/", agentDashboardRoute);
protectedApi.route("/", decisionsRoute);
protectedApi.route("/", pushSubscriptionsRoute);
protectedApi.route("/", projectApiKeysRoute);
protectedApi.route("/", usageRoute);
protectedApi.route("/", projectCreationRequestsRoute);
protectedApi.route("/", artifactPreviewTokenRoute);
// The Web shows artifacts but never creates, edits or downloads them
// (ADR-0010 §7); those stay on the CLI / API key routes. Only personal pins and
// archive / restore are writes here.
protectedApi.route(
  "/projects",
  createArtifactReadRoutes({ readMiddleware: [] }),
);
protectedApi.route("/projects", createArtifactPinRoutes());
protectedApi.route(
  "/projects",
  createArtifactArchiveRoutes({ writeMiddleware: [] }),
);

api.route("/", protectedApi);

app.route("/api", api);
app.route("/api-key", apiKeyRoute);

const programmaticApi = new Hono<Env>();
programmaticApi.use("*", rejectCrossOriginWrites());
programmaticApi.use("*", devAuth());
programmaticApi.use("*", requireAuth());
programmaticApi.use("*", requireAppEntitlement());
programmaticApi.use("*", requireProjectWritable());
programmaticApi.route("/", mcpRoute);
programmaticApi.route("/", cliRoute);

app.route(PROGRAMMATIC_API_BASE_PATH, programmaticApi);

// Authorized by capability token only; must stay ahead of the SPA fallback.
app.route("/", artifactContentRoute);

async function serveSpaIndex(c: Context<Env>) {
  const response = await c.env.ASSETS.fetch(
    new Request(new URL("/index.html", c.req.url)),
  );
  const containerId = resolveGtmContainerId(c.env);
  const page = new Response(response.body, {
    status: response.status,
    headers: {
      ...Object.fromEntries(response.headers),
      ...spaIndexHeaders(
        new URL(c.req.url).origin,
        resolveSpaContentOrigin(c.env),
        { analytics: containerId !== null },
      ),
    },
  });
  if (!containerId) return page;
  return new HTMLRewriter()
    .on("head", {
      element(head) {
        head.append(gtmContainerMeta(containerId), { html: true });
      },
    })
    .transform(page);
}

app.get("/login", serveSpaIndex);
app.route("/logout", logoutRoute);

// サインインしていない訪問者には、ルートで公開のランディングページを見せる。
// サインイン済みなら従来どおりアプリ(SPA)を返す。
app.get(
  "/",
  devAuth(),
  async (c, next) => {
    const currentUser = await resolveCurrentUser(c.req.raw, c.env)
      .then((resolved) => resolved.user)
      .catch(() => null);
    if (!currentUser) return serveLandingPage(c.req.raw, c.env);
    await next();
  },
  requireAuth({ redirectOnFailure: true }),
  rejectBlockedUser(),
  serveSpaIndex,
);

app.get(
  "*",
  devAuth(),
  requireAuth({ redirectOnFailure: true }),
  rejectBlockedUser(),
  serveSpaIndex,
);

class McpOAuthApiHandler extends WorkerEntrypoint<OAuthBindings> {
  async fetch(request: Request) {
    const props = this.ctx.props as OAuthUserProps | undefined;
    if (!props?.id) {
      return new Response("Unauthorized", { status: 401 });
    }

    const currentUser: CurrentUser = {
      id: props.id,
      email: props.email,
    };

    const denial = await getAppEntitlementDenial(this.env.DB, currentUser.id);
    if (denial) {
      return Response.json(denial, { status: 403 });
    }

    const url = new URL(request.url);
    if (url.pathname.startsWith(`${PROGRAMMATIC_API_BASE_PATH}/mcp`)) {
      if (props.apiKey) return new Response("Unauthorized", { status: 401 });
      return handleMcpRequest(
        request,
        this.env,
        currentUser,
        mcpAgentName(props.clientName),
        (work) => this.ctx.waitUntil(work),
      );
    }
    if (url.pathname.startsWith(`${PROGRAMMATIC_API_BASE_PATH}/v1`)) {
      const cliApp = new Hono<Env>();
      cliApp.onError(logUnhandledError);
      cliApp.use("*", async (c, next) => {
        c.set("currentUser", currentUser);
        await next();
      });
      cliApp.use("*", restrictApiKeyAccess(props.apiKey));
      cliApp.use("*", requireProjectWritable());
      cliApp.route("/", cliRoute);
      const routedUrl = new URL(request.url);
      routedUrl.pathname = routedUrl.pathname.replace(
        PROGRAMMATIC_API_BASE_PATH,
        "",
      );
      const routedRequest = new Request(routedUrl, request);
      if (props.apiKey) {
        this.ctx.waitUntil(
          new D1ProjectApiKeyRepository(this.env.DB).touchLastUsed(
            props.apiKey.id,
            new Date().toISOString(),
          ),
        );
      }
      return cliApp.fetch(routedRequest, this.env, this.ctx);
    }

    return new Response("Not found", { status: 404 });
  }
}

function withCookies(response: Response, cookies: string[]): Response {
  if (cookies.length === 0) return response;
  const copy = new Response(response.body, response);
  for (const cookie of cookies) copy.headers.append("Set-Cookie", cookie);
  return copy;
}

const oauthDefaultHandler = {
  async fetch(
    request: Request,
    env: OAuthBindings,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/oauth/authorize") {
      const { user: currentUser, setCookies } = await resolveCurrentUser(
        request,
        env,
      );
      if (!currentUser) {
        // Access のほかに手段があるときは、ログイン画面で選んで同意画面に戻る。
        const returnTo = encodeURIComponent(url.pathname + url.search);
        const loginPath =
          isAccessSignInEnabled(env) && !hasOwnSignIn(env)
            ? ACCESS_LOGIN_PATH
            : `/login?returnTo=${returnTo}`;
        return Response.redirect(new URL(loginPath, request.url), 302);
      }
      const denial = await getAppEntitlementDenial(env.DB, currentUser.id);
      if (denial) {
        return Response.json(denial, { status: 403 });
      }

      if (request.method === "POST") {
        return withCookies(
          await handleConsentDecision(request, env, currentUser),
          setCookies,
        );
      }
      if (request.method === "GET") {
        return withCookies(
          await renderConsentPage(request, env, currentUser),
          setCookies,
        );
      }
      return new Response("Method not allowed", { status: 405 });
    }

    return app.fetch(request, env, ctx);
  },
};

function createOAuthProvider(request: Request) {
  const origin = new URL(request.url).origin;
  const mcpApiRoute = `${origin}${PROGRAMMATIC_API_BASE_PATH}/mcp`;
  const cliApiRoute = `${origin}${PROGRAMMATIC_API_BASE_PATH}/v1`;

  return new OAuthProvider<OAuthBindings>({
    apiRoute: [mcpApiRoute, cliApiRoute],
    apiHandler: McpOAuthApiHandler,
    defaultHandler: oauthDefaultHandler,
    authorizeEndpoint: `${origin}/oauth/authorize`,
    tokenEndpoint: `${origin}/oauth/token`,
    clientRegistrationEndpoint: `${origin}/oauth/register`,
    scopesSupported: ["mcp"],
    allowPlainPKCE: false,
    // OAuth で発行していない Bearer はここに来る。API キー以外は null になり、
    // 従来どおり invalid_token になる。
    resolveExternalToken: async ({ token, request, env }) => {
      const props = await resolveProgrammaticApiKey(
        (env as OAuthBindings).DB,
        request,
        token,
        `${PROGRAMMATIC_API_BASE_PATH}/v1`,
      );
      return props ? { props } : null;
    },
    // Claude などのクライアントが client_id に metadata 文書の URL を使えるようにする。
    // 動的登録と違い登録の呼び出しが要らないため、送信元 IP が少数に集まる
    // クライアントでも OAUTH_REGISTER_RATE_LIMITER に当たらない。取得は
    // global_fetch_strictly_public で公開アドレスに限られる。
    clientIdMetadataDocumentEnabled: true,
    resourceMetadata: {
      authorization_servers: [origin],
      scopes_supported: ["mcp"],
      bearer_methods_supported: ["header"],
      resource_name: "tatsumaki API",
    },
  });
}

function isMcpOAuthEnabled(env: Bindings): env is OAuthBindings {
  return env.OAUTH_KV !== undefined && !env.DEV_AUTH_EMAIL;
}

export default {
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext) {
    const contentHostResponse = await routeByContentHost(request, env, ctx);
    if (contentHostResponse) return contentHostResponse;

    if (!isMcpOAuthEnabled(env)) {
      return app.fetch(request, env, ctx);
    }

    if (
      request.method === "POST" &&
      new URL(request.url).pathname === "/oauth/register" &&
      (await isRateLimited(env.OAUTH_REGISTER_RATE_LIMITER, [
        `ip:${request.headers.get("cf-connecting-ip") ?? "unknown"}`,
      ]))
    ) {
      return Response.json(
        { error: "rate_limited", error_description: "Too many registrations" },
        { status: 429 },
      );
    }

    return createOAuthProvider(request).fetch(request, env, ctx);
  },
  async scheduled(
    _event: ScheduledEvent,
    env: Bindings,
    ctx: ExecutionContext,
  ) {
    ctx.waitUntil(
      (async () => {
        await ensureIterationsForAllProjects(env.DB);
        const snapshotResult = await recordBurndownSnapshotsAllActiveIterations(
          env.DB,
        );
        if (snapshotResult.isErr()) {
          console.error(
            "Failed to record burndown snapshots:",
            snapshotResult.error,
          );
        } else {
          console.info("Burndown snapshots recorded", {
            activeIterationCount: snapshotResult.value.activeIterationCount,
          });
        }
      })(),
    );
    // Independent of the iteration work above: neither can fail the other.
    ctx.waitUntil(cleanupArtifactsScheduled(env));
    ctx.waitUntil(sweepUnreferencedObjectsScheduled(env));
    ctx.waitUntil(notifyProjectRenamesScheduled(env));
    ctx.waitUntil(recoverProjectCreationsScheduled(env));
    ctx.waitUntil(recoverProjectDeletionsScheduled(env));
    ctx.waitUntil(recoverOwnershipTransfersScheduled(env));
  },
};

export { PlanningPokerDO, StoryMapDO };
