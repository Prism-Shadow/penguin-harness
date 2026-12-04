/**
 * The ten adapter methods. Capabilities come from the driver. A route the driver does not
 * implement still checks the token first, then answers 501.
 */
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  RsiError,
  validateHookUninstallRequest,
  type AccessLevel,
  type ConnectionMode,
  type HarnessInfo,
  type RsiErrorPhase,
  type VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { AdapterDatabase } from "../db.js";
import type { HarnessDriver, ListTracesArgs, PullTraceArgs } from "../drivers/types.js";
import type { SkillEngine } from "../skills/engine.js";
import {
  errorResponse,
  HttpRefusal,
  inferPhase,
  jsonMediaType,
  refuse,
  SKILLS_PUSH_BODY_LIMIT,
} from "./edge.js";
import { requireControl, type StoredControlToken } from "./gate.js";

type Obj = Record<string, unknown>;

export interface AdapterRoutesOptions {
  driver: HarnessDriver;
  engine: SkillEngine;
  db: AdapterDatabase;
  sourceId: string;
  agentId?: string;
  connectionModes: readonly ConnectionMode[];
  accessLevel: AccessLevel;
  defaultVisibility: VisibilityMap;
  tokens: readonly StoredControlToken[];
}

export function mountAdapterRoutes(app: Hono, options: AdapterRoutesOptions): void {
  const { driver, engine, db, tokens } = options;

  app.get("/v1/info", requireControl(tokens, { scope: "control:read", phase: "discovery" }), (c) =>
    c.json(infoOf(options)),
  );

  app.post(
    "/v1/traces/list",
    requireControl(tokens, { scope: "control:read", phase: "pull_traces" }),
    async (c) => {
      requireCapability(driver.capabilities().traces.list, "pull_traces", "traces.list");
      const body = await readObjectBody(c, "pull_traces");
      return c.json(await driver.listTraces(body as ListTracesArgs));
    },
  );

  app.post(
    "/v1/traces/pull",
    requireControl(tokens, { scope: "control:read", phase: "pull_traces" }),
    async (c) => {
      requireCapability(driver.capabilities().traces.pull, "pull_traces", "traces.pull");
      const body = await readObjectBody(c, "pull_traces");
      return c.json(
        await driver.pullTrace(body as unknown as PullTraceArgs, (sessionId, content, metadata) =>
          db.assignRevision(options.sourceId, sessionId, content, metadata),
        ),
      );
    },
  );

  app.post(
    "/v1/skills/pull",
    requireControl(tokens, { scope: "control:read", phase: "skills" }),
    async (c) => {
      requireCapability(driver.capabilities().skills.pull, "skills", "skills.pull");
      const body = await readObjectBody(c, "skills");
      const agentId = namedAgent(body.agent_id, options.agentId, "skills");
      const skillsDir = await driver.resolveSkillsDir(agentId, "skills");
      return c.json(await engine.pull(skillsDir, body));
    },
  );

  app.post(
    "/v1/skills/push",
    bodyLimit({
      maxSize: SKILLS_PUSH_BODY_LIMIT,
      onError: (c) =>
        errorResponse(
          c,
          new RsiError("skill_too_large", "The skills.push body exceeds 20 MB.", { phase: "push" }),
        ),
    }),
    requireControl(tokens, { scope: "skills:write", phase: "push" }),
    async (c) => {
      const skills = driver.capabilities().skills;
      requireCapability(skills.push, "push", "skills.push");
      if (!skills.writable) {
        throw new RsiError("target_write_denied", "This source's Skills are read-only.", {
          phase: "push",
        });
      }
      const body = await readObjectBody(c, "push");
      const agentId = namedAgent(body.agent_id, options.agentId, "push");
      const skillsDir = await driver.resolveSkillsDir(agentId, "push");
      return c.json(await engine.push(skillsDir, agentId, body));
    },
  );

  app.post(
    "/v1/skills/rollback",
    requireControl(tokens, { scope: "skills:write", phase: "rollback" }),
    async (c) => {
      requireCapability(driver.capabilities().skills.rollback, "rollback", "skills.rollback");
      const body = await readObjectBody(c, "rollback");
      const requested = requestedAgent(body.agent_id, options.agentId);
      if (typeof body.agent_id === "string")
        await driver.resolveSkillsDir(body.agent_id, "rollback");
      return c.json(
        await engine.rollback(
          body,
          (agentId) => driver.resolveSkillsDir(agentId, "rollback"),
          requested,
        ),
      );
    },
  );

  app.post(
    "/v1/hooks",
    requireControl(tokens, { scope: "hooks:manage", phase: "hook" }),
    async (c) => {
      if (!driver.capabilities().hooks.install || driver.hooks === undefined) {
        throw unsupported("hook", "Hook installation is not supported.");
      }
      return c.json(await driver.hooks.install(await readObjectBody(c, "hook")));
    },
  );

  app.get(
    "/v1/hooks/status",
    requireControl(tokens, { scope: "hooks:read", phase: "hook" }),
    async (c) => {
      if (driver.hooks === undefined) throw unsupported("hook", "Hook status is not supported.");
      const hookId = c.req.query("hook_id");
      return c.json(await driver.hooks.status(hookId === "" ? undefined : hookId));
    },
  );

  app.delete(
    "/v1/hooks/:hook_id",
    requireControl(tokens, { scope: "hooks:manage", phase: "hook" }),
    async (c) => {
      if (!driver.capabilities().hooks.install || driver.hooks === undefined) {
        throw unsupported("hook", "Hook removal is not supported.");
      }
      const body = await readOptionalHookUninstallBody(c);
      return c.json(await driver.hooks.remove(c.req.param("hook_id"), body.purge_buffer));
    },
  );

  app.post(
    "/v1/eval/run",
    requireControl(tokens, { scope: "eval:run", phase: "eval" }),
    async (c) => {
      if (!driver.capabilities().eval.run || driver.evalRun === undefined) {
        throw unsupported("eval", "Remote evaluation is not supported.");
      }
      const result = await driver.evalRun(await readObjectBody(c, "eval"));
      // An asynchronous run is accepted, not finished: 202 with the job's id.
      return "job_id" in result ? c.json(result, 202) : c.json(result);
    },
  );

  app.get(
    "/v1/eval/jobs/:job_id",
    requireControl(tokens, { scope: "eval:run", phase: "eval" }),
    async (c) => {
      if (!driver.capabilities().eval.run || driver.evalJob === undefined) {
        throw unsupported("eval", "Evaluation jobs are not supported.");
      }
      return c.json(await driver.evalJob(c.req.param("job_id")));
    },
  );

  app.all("/v1/*", (c) =>
    refuse(
      c,
      404,
      "invalid_request",
      `No RSI endpoint ${c.req.method} ${c.req.path}.`,
      inferPhase(c.req.path),
    ),
  );
}

function infoOf(options: AdapterRoutesOptions): HarnessInfo {
  const { driver } = options;
  return {
    protocol_version: "v1",
    source_id: options.sourceId,
    harness_type: driver.harnessType,
    ...(driver.harnessVersion !== undefined ? { harness_version: driver.harnessVersion } : {}),
    connection_modes: [...options.connectionModes],
    access_level: options.accessLevel,
    capabilities: driver.capabilities(),
    default_visibility: options.defaultVisibility,
  };
}

function requireCapability(offered: boolean, phase: RsiErrorPhase, method: string): void {
  if (!offered) throw unsupported(phase, `This source does not offer ${method}.`);
}

function unsupported(phase: RsiErrorPhase, message: string): RsiError {
  return new RsiError("unsupported_capability", message, { phase });
}

function namedAgent(requested: unknown, bound: string | undefined, phase: RsiErrorPhase): string {
  if (requested === undefined) {
    if (bound === undefined) {
      throw new RsiError("invalid_request", "agent_id is required.", { phase });
    }
    return bound;
  }
  if (typeof requested !== "string") {
    throw new RsiError("invalid_request", "agent_id is not a valid Agent id.", { phase });
  }
  return requested;
}

function requestedAgent(requested: unknown, bound: string | undefined): string | null {
  if (requested !== undefined) {
    if (typeof requested !== "string") {
      throw new RsiError("invalid_request", "agent_id is not a valid Agent id.", {
        phase: "rollback",
      });
    }
    return requested;
  }
  return bound ?? null;
}

/** Request-body caps: ordinary calls are small; eval carries a whole workspace. */
const DEFAULT_BODY_LIMIT = 2 * 1024 * 1024;
const LARGE_BODY_LIMIT = 32 * 1024 * 1024;

function bodyLimitFor(phase: RsiErrorPhase): number {
  // Push has its own 20 MiB route middleware; the reader uses the same cap for chunked bodies.
  if (phase === "push") return SKILLS_PUSH_BODY_LIMIT;
  return phase === "eval" ? LARGE_BODY_LIMIT : DEFAULT_BODY_LIMIT;
}

function payloadTooLarge(phase: RsiErrorPhase, limit: number): RsiError {
  return new RsiError(
    "payload_too_large",
    `The request body exceeds the ${limit / (1024 * 1024)} MB limit.`,
    { phase },
  );
}

/**
 * Reads the body while counting bytes. A declared content-length over the phase's limit is
 * refused before any read; otherwise the stream is cut off the moment it passes the limit, so
 * memory stays bounded by the limit rather than by what the client sends.
 */
async function readBodyText(c: Context, phase: RsiErrorPhase): Promise<string> {
  const limit = bodyLimitFor(phase);
  const declared = c.req.header("content-length");
  if (declared !== undefined) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > limit) throw payloadTooLarge(phase, limit);
  }
  const body = c.req.raw.body;
  if (body === null) return "";
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        throw payloadTooLarge(phase, limit);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RsiError) throw error;
    throw new RsiError("invalid_request", "The request body cannot be read.", { phase });
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

/** Reads the body once. An absent or empty body is `undefined` only when it is optional. */
async function readJsonBody(
  c: Context,
  phase: RsiErrorPhase,
  options: { optional?: boolean } = {},
): Promise<unknown> {
  const raw = await readBodyText(c, phase);
  if (raw.trim() === "") {
    if (options.optional === true) return undefined;
    throw new RsiError("invalid_request", "The request body must be valid JSON.", { phase });
  }
  if (!jsonMediaType(c.req.header("content-type"))) {
    throw new HttpRefusal(415, "invalid_request", "The body must be application/json.", phase);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new RsiError("invalid_request", "The request body must be valid JSON.", { phase });
  }
}

async function readObjectBody(c: Context, phase: RsiErrorPhase): Promise<Obj> {
  const parsed = await readJsonBody(c, phase);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new RsiError("invalid_request", "The request body must be a JSON object.", { phase });
  }
  const body = parsed as Obj;
  if (body.protocol_version !== undefined && body.protocol_version !== "v1") {
    throw new RsiError(
      "protocol_version_unsupported",
      `Protocol version ${JSON.stringify(body.protocol_version)} is not supported.`,
      { phase, details: { supported: ["v1"] } },
    );
  }
  return body;
}

/** A DELETE body is optional: no body means `purge_buffer: false`. */
async function readOptionalHookUninstallBody(c: Context) {
  return validateHookUninstallRequest(await readJsonBody(c, "hook", { optional: true }));
}
