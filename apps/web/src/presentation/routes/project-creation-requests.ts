import { OFFER_ID_PATTERN } from "../../application/ports/project-creation-acquisition";
import { Hono } from "hono";
import { ControlPlaneAcquisitionChoices } from "../../infrastructure/entitlements/control-plane-acquisition-choices";
import { chosenTerms, isChoiceId } from "../chosen-terms";
import { INVALID_PROJECT_NAME_ERROR } from "../../application/usecases/create-project";
import {
  completeProjectCreation,
  logProviderFailure,
  PROJECT_CREATION_ACQUISITION_UNAVAILABLE_ERROR,
  PROJECT_CREATION_ENTITLEMENT_UNAVAILABLE_ERROR,
  PROJECT_CREATION_INVITATION_UNAVAILABLE_ERROR,
  PROJECT_CREATION_REQUEST_NOT_FOUND_ERROR,
  startInvitedProjectCreation,
  startProjectCreation,
} from "../../application/usecases/project-creation-request";
import { D1ProjectCreationRequestRepository } from "../../infrastructure/db/repositories/d1-project-creation-request-repository";
import { D1ProjectRepository } from "../../infrastructure/db/repositories/d1-project-repository";
import { ControlPlaneCreationAcquisition } from "../../infrastructure/entitlements/control-plane-creation-acquisition";
import { ControlPlaneCreationEligibility } from "../../infrastructure/entitlements/control-plane-creation-eligibility";
import type { Env } from "../../index";

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
const INVITATION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
const INVITED_PROJECT_NAME_MAX_LENGTH = 200;

export const projectCreationRequestsRoute = new Hono<Env>();

projectCreationRequestsRoute.get(
  "/project-creation-requests/offer",
  async (c) => {
    if (c.env.ENTITLEMENT_MODE !== "control-plane") {
      return c.json({ offer: null });
    }
    if (!c.env.CONTROL_PLANE) {
      return c.json({ error: "Creation is temporarily unavailable" }, 503);
    }
    try {
      const locale = c.req.query("locale") === "en" ? "en" : "ja";
      const countryCode = c.req.header("cf-ipcountry");
      const [offer, choices] = await Promise.all([
        new ControlPlaneCreationAcquisition(c.env.CONTROL_PLANE).getOffer({
          accountId: c.get("currentUser").id,
          locale,
        }),
        new ControlPlaneAcquisitionChoices(c.env.CONTROL_PLANE).getChoices({
          locale,
          ...(countryCode && { countryCode }),
        }),
      ]);
      return c.json({ ...offer, ...choices });
    } catch (error) {
      logProviderFailure("offer", error);
      return c.json({ error: "Creation is temporarily unavailable" }, 503);
    }
  },
);

projectCreationRequestsRoute.post("/project-creation-requests", async (c) => {
  if (c.env.ENTITLEMENT_MODE !== "control-plane" || !c.env.CONTROL_PLANE) {
    return c.json({ error: "Creation is not available" }, 409);
  }

  let body: {
    name?: unknown;
    idempotencyKey?: unknown;
    offerId?: unknown;
    locale?: unknown;
    choiceId?: unknown;
  };
  try {
    body = await c.req.json<typeof body>();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }
  if (typeof body.name !== "string") {
    return c.json({ error: "Project name is required" }, 400);
  }
  if (
    typeof body.idempotencyKey !== "string" ||
    !IDEMPOTENCY_KEY_PATTERN.test(body.idempotencyKey)
  ) {
    return c.json({ error: "idempotencyKey is invalid" }, 400);
  }
  if (
    body.offerId !== undefined &&
    (typeof body.offerId !== "string" || !OFFER_ID_PATTERN.test(body.offerId))
  ) {
    return c.json({ error: "offerId is invalid" }, 400);
  }

  if (body.choiceId !== undefined && !isChoiceId(body.choiceId)) {
    return c.json({ error: "choiceId is invalid" }, 400);
  }

  const origin = new URL(c.req.url).origin;
  const result = await startProjectCreation(
    {
      requests: new D1ProjectCreationRequestRepository(c.env.DB),
      eligibility: new ControlPlaneCreationEligibility(c.env.CONTROL_PLANE),
      acquisition: new ControlPlaneCreationAcquisition(c.env.CONTROL_PLANE),
    },
    {
      userId: c.get("currentUser").id,
      name: body.name,
      idempotencyKey: body.idempotencyKey,
      offer:
        body.offerId === undefined
          ? null
          : {
              offerId: body.offerId,
              locale: body.locale === "en" ? "en" : "ja",
            },
      successUrl: (projectId) =>
        `${origin}/projects/new/complete?request=${encodeURIComponent(projectId)}`,
      cancelUrl: `${origin}/projects/new?acquisition=cancel`,
      terms: chosenTerms(body.choiceId, body.locale),
    },
  );

  if (result.isOk()) {
    if (result.value.kind === "offer_unavailable") {
      return c.json(
        {
          error: "The offer is no longer available",
          code: "offer_unavailable",
          notice: result.value.notice,
        },
        409,
      );
    }
    if (result.value.kind === "refused") {
      return c.json(
        {
          error: result.value.notice.text,
          code: "refused",
          notice: result.value.notice,
        },
        409,
      );
    }
    return c.json(result.value, 201);
  }
  switch (result.error) {
    case INVALID_PROJECT_NAME_ERROR:
      return c.json({ error: "Project name is required" }, 400);
    case PROJECT_CREATION_ENTITLEMENT_UNAVAILABLE_ERROR:
    case PROJECT_CREATION_ACQUISITION_UNAVAILABLE_ERROR:
      console.error("Project creation acquisition unavailable", {
        reason: result.error,
      });
      return c.json({ error: "Creation is temporarily unavailable" }, 503);
    default:
      return c.json({ error: "Failed to start project creation" }, 500);
  }
});

projectCreationRequestsRoute.post(
  "/project-creation-requests/invitation",
  async (c) => {
    if (c.env.ENTITLEMENT_MODE !== "control-plane" || !c.env.CONTROL_PLANE) {
      return c.json({ error: "Creation is not available" }, 409);
    }

    let body: { name?: unknown; token?: unknown };
    try {
      body = await c.req.json<{ name?: unknown; token?: unknown }>();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    if (
      typeof body.name !== "string" ||
      body.name.trim().length > INVITED_PROJECT_NAME_MAX_LENGTH
    ) {
      return c.json({ error: "Project name is invalid" }, 400);
    }
    if (
      typeof body.token !== "string" ||
      !INVITATION_TOKEN_PATTERN.test(body.token)
    ) {
      return c.json(
        {
          error: "Invitation is not available",
          code: "invitation_unavailable",
        },
        409,
      );
    }

    const result = await startInvitedProjectCreation(
      {
        requests: new D1ProjectCreationRequestRepository(c.env.DB),
        invitation: new ControlPlaneCreationEligibility(c.env.CONTROL_PLANE),
      },
      {
        userId: c.get("currentUser").id,
        name: body.name,
        token: body.token,
      },
    );

    if (result.isOk()) {
      return c.json(result.value, 201);
    }
    switch (result.error) {
      case INVALID_PROJECT_NAME_ERROR:
        return c.json({ error: "Project name is required" }, 400);
      case PROJECT_CREATION_INVITATION_UNAVAILABLE_ERROR:
        return c.json(
          {
            error: "Invitation is not available",
            code: "invitation_unavailable",
          },
          409,
        );
      case PROJECT_CREATION_ACQUISITION_UNAVAILABLE_ERROR:
        console.error("Invited project creation unavailable");
        return c.json({ error: "Creation is temporarily unavailable" }, 503);
      default:
        return c.json({ error: "Failed to start project creation" }, 500);
    }
  },
);

projectCreationRequestsRoute.post(
  "/project-creation-requests/:projectId/complete",
  async (c) => {
    if (c.env.ENTITLEMENT_MODE !== "control-plane" || !c.env.CONTROL_PLANE) {
      return c.json({ error: "Creation is not available" }, 409);
    }
    const result = await completeProjectCreation(
      {
        requests: new D1ProjectCreationRequestRepository(c.env.DB),
        projects: new D1ProjectRepository(c.env.DB),
        eligibility: new ControlPlaneCreationEligibility(c.env.CONTROL_PLANE),
      },
      {
        userId: c.get("currentUser").id,
        projectId: c.req.param("projectId"),
      },
    );

    if (result.isOk()) {
      if (result.value.status === "created") {
        return c.json({ status: "created", project: result.value.project });
      }
      if (result.value.status === "denied") {
        return c.json({ status: "denied" }, 409);
      }
      return c.json({ status: "pending" }, 202);
    }
    switch (result.error) {
      case PROJECT_CREATION_REQUEST_NOT_FOUND_ERROR:
        return c.json({ error: "Project creation request not found" }, 404);
      case PROJECT_CREATION_ENTITLEMENT_UNAVAILABLE_ERROR:
        return c.json({ error: "Entitlement is temporarily unavailable" }, 503);
      default:
        return c.json({ error: "Failed to create project" }, 500);
    }
  },
);
