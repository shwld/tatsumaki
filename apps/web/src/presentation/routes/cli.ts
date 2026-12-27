import { Hono } from "hono";
import type { Env } from "../../index";
import { cliV1Route } from "./cli/v1";
import { captureActorChannel } from "../middleware/actor-origin";
import { captureAgentName } from "../middleware/agent-name";

export const cliRoute = new Hono<Env>();

cliRoute.use("*", captureActorChannel("cli"));
cliRoute.use("*", captureAgentName());
cliRoute.route("/v1", cliV1Route);
