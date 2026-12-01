/**
 * The RSI API's public routes, `/api/rsi/v1`, mounted in front of the cookie gate: an adapter
 * on a source machine has no cookie, only the token it was given.
 *
 *   POST /traces/push      ingest token                  one Session revision, merged and stored
 *   GET  /info             control token, control:read   what this source is and offers
 *   POST /traces/list      control token, control:read   this server's own Sessions, paged
 *   POST /traces/pull      control token, control:read   one Session as a native snapshot
 *   POST /skills/pull      control token, control:read   installed Skills as bundles
 *   POST /skills/push      control token, skills:write   a verified Skill, backed up and swapped in
 *   POST /skills/rollback  control token, skills:write   a backup, restored
 *   *    anything else     404                           JSON `RsiErrorEnvelope`, never the SPA
 *
 * The native Penguin Adapter is this server answering as one of its own sources; hooks and eval
 * are not served. Every failure leaves as an `RsiErrorEnvelope` (the group's own `onError`),
 * since the platform's `{ error: { code, message } }` has no `phase`, `retryable` or
 * `repair_hint`. No CORS header is set here or by the global guards, and no cookie is read.
 */
import { Hono } from "hono";
import type { Context } from "hono";
import { RsiError } from "@prismshadow/rsi-protocol";
import type { HarnessInfo, RsiErrorPhase } from "@prismshadow/rsi-protocol";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { RsiSourceRow, RsiStore } from "@prismshadow/penguin-library-rsi";
import { HttpError, isHttpError } from "../http/errors.js";
import { mediaType } from "@prismshadow/penguin-library-http/media-type";
import { requireRsiAuth } from "./gate.js";
import type { RsiEnv } from "./gate.js";
import { rsiErrorResponse } from "./http-edge.js";
import type { RsiIngest } from "./ingest.js";
import { isObject } from "./native-common.js";
import type { Obj } from "./native-common.js";
import { pullNativeSkills, pushNativeSkills, rollbackNativeSkills } from "./native-skills.js";
import type { NativeSkillsDeps } from "./native-skills.js";
import { listNativeTraces, pullNativeTrace } from "./native-traces.js";
import type { NativeTracesDeps } from "./native-traces.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

export interface RsiPublicDeps extends NativeTracesDeps, NativeSkillsDeps {
  store: Pick<RsiStore, "findTokenByHash" | "getSource" | "touchToken"> &
    NativeTracesDeps["store"] &
    NativeSkillsDeps["store"];
  ingest: Pick<RsiIngest, "ingestPush">;
  errors: Pick<Errors, "record">;
  now: () => Date;
}

async function readJsonBody(c: Context, phase: RsiErrorPhase): Promise<unknown> {
  if (mediaType(c.req.header("content-type"))?.essence !== "application/json") {
    throw new HttpError(415, "unsupported_media_type", "The body must be application/json.");
  }
  try {
    return await c.req.json();
  } catch {
    throw new RsiError("invalid_request", "The request body must be valid JSON.", { phase });
  }
}

/** A JSON object body that names no protocol version but `v1`. */
async function readObjectBody(c: Context, phase: RsiErrorPhase): Promise<Obj> {
  const body = await readJsonBody(c, phase);
  if (!isObject(body)) {
    throw new RsiError("invalid_request", "The request body must be a JSON object.", { phase });
  }
  if (body.protocol_version !== undefined && body.protocol_version !== "v1") {
    throw new RsiError(
      "protocol_version_unsupported",
      `Protocol version ${JSON.stringify(body.protocol_version)} is not supported.`,
      { phase, details: { supported: ["v1"] } },
    );
  }
  return body;
}

function infoOf(source: RsiSourceRow): HarnessInfo {
  return {
    protocol_version: "v1",
    source_id: source.sourceId,
    harness_type: source.harnessType,
    ...(source.harnessVersion !== null ? { harness_version: source.harnessVersion } : {}),
    connection_modes: source.connectionModes,
    access_level: source.accessLevel,
    capabilities: source.capabilities,
    default_visibility: source.defaultVisibility,
  };
}

function requireNativePenguin(source: RsiSourceRow, phase: RsiErrorPhase, method: string): void {
  if (source.harnessType !== "penguin") {
    throw new RsiError(
      "unsupported_capability",
      `${method} on this endpoint is served only for native Penguin sources.`,
      { phase },
    );
  }
}

export function rsiPublicRoutes(deps: RsiPublicDeps): Hono<AppEnv> {
  const app = new Hono<RsiEnv>();

  // The group's own handler: a sub-app that sets one answers its errors itself, so nothing
  // here reaches the platform's `handleError`.
  app.onError((err, c) => {
    if (!(err instanceof RsiError) && !isHttpError(err)) {
      deps.errors.record({ source: "http", err });
    }
    return rsiErrorResponse(err, c);
  });

  app.post(
    "/traces/push",
    requireRsiAuth(deps, { role: "ingest", scope: "traces:push", phase: "push_traces" }),
    async (c) => {
      const body = await readJsonBody(c, "push_traces");
      return c.json(await deps.ingest.ingestPush(c.var.rsiAuth.source, body));
    },
  );

  app.get(
    "/info",
    requireRsiAuth(deps, { role: "control", scope: "control:read", phase: "discovery" }),
    (c) => c.json(infoOf(c.var.rsiAuth.source)),
  );

  app.post(
    "/traces/list",
    requireRsiAuth(deps, { role: "control", scope: "control:read", phase: "pull_traces" }),
    async (c) => {
      const source = c.var.rsiAuth.source;
      requireNativePenguin(source, "pull_traces", "traces.list");
      return c.json(await listNativeTraces(deps, source, await readObjectBody(c, "pull_traces")));
    },
  );

  app.post(
    "/traces/pull",
    requireRsiAuth(deps, { role: "control", scope: "control:read", phase: "pull_traces" }),
    async (c) => {
      const source = c.var.rsiAuth.source;
      requireNativePenguin(source, "pull_traces", "traces.pull");
      return c.json(await pullNativeTrace(deps, source, await readObjectBody(c, "pull_traces")));
    },
  );

  app.post(
    "/skills/pull",
    requireRsiAuth(deps, { role: "control", scope: "control:read", phase: "skills" }),
    async (c) => {
      const source = c.var.rsiAuth.source;
      requireNativePenguin(source, "skills", "skills.pull");
      return c.json(await pullNativeSkills(deps, source, await readObjectBody(c, "skills")));
    },
  );

  app.post(
    "/skills/push",
    requireRsiAuth(deps, { role: "control", scope: "skills:write", phase: "push" }),
    async (c) => {
      const source = c.var.rsiAuth.source;
      requireNativePenguin(source, "push", "skills.push");
      return c.json(await pushNativeSkills(deps, source, await readObjectBody(c, "push")));
    },
  );

  app.post(
    "/skills/rollback",
    requireRsiAuth(deps, { role: "control", scope: "skills:write", phase: "rollback" }),
    async (c) => {
      const source = c.var.rsiAuth.source;
      requireNativePenguin(source, "rollback", "skills.rollback");
      return c.json(await rollbackNativeSkills(deps, source, await readObjectBody(c, "rollback")));
    },
  );

  app.post(
    "/hooks",
    requireRsiAuth(deps, { role: "control", scope: "hooks:manage", phase: "hook" }),
    () => {
      throw new RsiError("unsupported_capability", "Hook installation is not supported in M1.", {
        phase: "hook",
      });
    },
  );

  app.get(
    "/hooks/status",
    requireRsiAuth(deps, { role: "control", scope: "hooks:read", phase: "hook" }),
    () => {
      throw new RsiError("unsupported_capability", "Hook status is not supported in M1.", {
        phase: "hook",
      });
    },
  );

  app.delete(
    "/hooks/:hook_id",
    requireRsiAuth(deps, { role: "control", scope: "hooks:manage", phase: "hook" }),
    () => {
      throw new RsiError("unsupported_capability", "Hook removal is not supported in M1.", {
        phase: "hook",
      });
    },
  );

  app.post(
    "/eval/run",
    requireRsiAuth(deps, { role: "control", scope: "eval:run", phase: "eval" }),
    () => {
      throw new RsiError("unsupported_capability", "Remote evaluation is not supported in M1.", {
        phase: "eval",
      });
    },
  );

  app.all("*", (c) => {
    throw new HttpError(404, "not_found", `No RSI endpoint ${c.req.method} ${c.req.path}.`);
  });

  return app as unknown as Hono<AppEnv>;
}
