import { Hono } from "hono";
import type { Env } from "../../index";
import { cliV1Route } from "./cli/v1";
import { captureAgentName } from "../middleware/agent-name";

export const cliRoute = new Hono<Env>();

cliRoute.use("*", captureAgentName());
cliRoute.route("/v1", cliV1Route);
