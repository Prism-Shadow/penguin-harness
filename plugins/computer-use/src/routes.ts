/**
 * HTTP routes for `@penguinharness/computer-use`, mounted at
 * `/api/projects/:projectId/computer-use` behind the host's sign-in (`HttpModule.routes`).
 *
 * Authorization & policy boundary:
 * - A human caller's own sign-in runs as that user (checked via `access.requireProjectAccess`).
 * - A call authenticated with the server's local API token (`sessionVia === "token"` — every
 *   Agent's shell credential) must name a Session (`sessionId`) of this Project and runs as the
 *   signed-in human driving the active run in that Session (`drivers.runDriverOf`), failing closed
 *   with 403 `session_required` or `driver_unknown`.
 * - The Project must list `@penguinharness/computer-use` for this machine (`403 plugin_not_enabled`).
 */
import { Hono, type Context } from "hono";
import { handleComputer, type ComputerCaller, type ComputerFile } from "./handler.js";
import type {
  ComputerUseMachineId,
  ComputerUseProjectAccess,
  ComputerUseProjectConfig,
  ComputerUseSessionDrivers,
  ComputerUseSessionLookup,
  ComputerUseUsers,
} from "./host.js";
import type { Probe } from "./probe.js";
import type { ComputerUseService } from "./service.js";

export const COMPUTER_USE_PACKAGE = "@penguinharness/computer-use";
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;
const MAX_INPUT_FILES = 16;

export interface ComputerUseRouteEnv {
  Variables: {
    user: { userId: string; isAdmin: boolean };
    sessionVia?: string;
  };
}

export interface ComputerUseRouteDeps {
  ready: () => { service: ComputerUseService; probe: Probe };
  access: Pick<ComputerUseProjectAccess, "canAccess" | "requireProjectAccess">;
  projectConfig: Pick<ComputerUseProjectConfig, "getPluginTables">;
  machineId: Pick<ComputerUseMachineId, "ownId">;
  sessions: Pick<ComputerUseSessionLookup, "findById">;
  drivers: Pick<ComputerUseSessionDrivers, "runDriverOf">;
  users: Pick<ComputerUseUsers, "findById">;
}

export interface ComputerUseRunOutputFile {
  name: string;
  mimeType?: string;
  data: string;
}

export interface ComputerUseRunResponse {
  exitCode: number;
  stdout: string;
  stderr: string;
  files?: ComputerUseRunOutputFile[];
}

class RouteError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function plainFileName(name: string): boolean {
  return (
    name.length > 0 && name.length <= 255 && name !== "." && name !== ".." && !/[/\\\0]/.test(name)
  );
}

function parseInputFiles(raw: unknown): Map<string, ComputerFile> {
  const files = new Map<string, ComputerFile>();
  if (raw === undefined) return files;
  if (!Array.isArray(raw) || raw.length > MAX_INPUT_FILES) {
    throw new RouteError(
      400,
      "invalid_request",
      `files must be an array of at most ${MAX_INPUT_FILES} entries.`,
    );
  }
  for (const item of raw) {
    if (item === null || typeof item !== "object" || Array.isArray(item)) {
      throw new RouteError(400, "invalid_request", "Each file entry must be an object.");
    }
    const { value, name, data } = item as { value?: unknown; name?: unknown; data?: unknown };
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      typeof name !== "string" ||
      !plainFileName(name) ||
      typeof data !== "string" ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
    ) {
      throw new RouteError(
        400,
        "invalid_request",
        "Each file entry must carry value, plain name, and base64 data.",
      );
    }
    files.set(value, { name, data: Buffer.from(data, "base64") });
  }
  return files;
}

function resolveSessionDriver(
  caller: ComputerCaller,
  deps: Pick<ComputerUseRouteDeps, "drivers" | "users" | "access">,
): ComputerCaller {
  const { sessionId, projectId } = caller;
  if (sessionId === undefined || projectId === undefined) {
    throw new RouteError(
      403,
      "session_required",
      "Computer Use runs for the person whose run is in progress in a Session: with the local API token, run it inside that Session (PENGUIN_SESSION_ID).",
    );
  }
  const userId = deps.drivers.runDriverOf(sessionId);
  const user = userId === null ? null : deps.users.findById(userId);
  if (user === null) {
    throw new RouteError(
      403,
      "driver_unknown",
      `No run a person started is in progress in Session ${sessionId}, so Computer Use cannot tell whom it runs for.`,
    );
  }
  if (!deps.access.canAccess(user.userId, projectId)) {
    throw new RouteError(
      403,
      "driver_unknown",
      `The person whose run is in progress in Session ${sessionId} cannot open Project ${projectId}.`,
    );
  }
  return { ...caller, userId: user.userId, isAdmin: user.isAdmin };
}

async function readJsonObject(c: Context<ComputerUseRouteEnv>): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await c.req.json();
  } catch {
    throw new RouteError(400, "invalid_json", "The body must be JSON.");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RouteError(400, "invalid_request", "The body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function computerUseRoutes(deps: ComputerUseRouteDeps): Hono<ComputerUseRouteEnv> {
  const app = new Hono<ComputerUseRouteEnv>();

  app.onError((err, c) => {
    if (err instanceof RouteError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status as 400);
    }
    const rawErr = err as unknown as { status?: unknown; code?: unknown };
    const status = typeof rawErr?.status === "number" ? rawErr.status : 500;
    const code = typeof rawErr?.code === "string" ? rawErr.code : "internal";
    const message = err instanceof Error ? err.message : String(err);
    if (status >= 500) console.error("[computer-use]", err);
    return c.json({ error: { code, message } }, status as 400);
  });

  app.post("/run", async (c) => {
    const projectId = c.req.param("projectId") ?? "";
    if (projectId === "") {
      throw new RouteError(400, "project_required", "projectId is required.");
    }
    const body = await readJsonObject(c);
    const args = body.args;
    if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) {
      throw new RouteError(400, "invalid_request", "args must be an array of strings.");
    }
    const language = body.language === "zh" ? "zh" : "en";
    const asDriver = c.var.sessionVia === "token";
    const user = c.var.user;
    if (!asDriver) {
      deps.access.requireProjectAccess(user.userId, projectId);
    }
    const caller: ComputerCaller = {
      userId: user.userId,
      isAdmin: user.isAdmin,
      projectId,
    };
    if (body.sessionId !== undefined && body.sessionId !== null && body.sessionId !== "") {
      if (typeof body.sessionId !== "string") {
        throw new RouteError(400, "invalid_request", "sessionId must be a string.");
      }
      const row = deps.sessions.findById(body.sessionId);
      if (row === null || row.projectId !== projectId) {
        throw new RouteError(404, "session_not_found", "Session does not exist in this Project.");
      }
      caller.sessionId = body.sessionId;
      if (row.agentId !== undefined) caller.agentId = row.agentId;
    }
    const runAs = asDriver ? resolveSessionDriver(caller, deps) : caller;

    let listed = false;
    try {
      const tables = await deps.projectConfig.getPluginTables(projectId);
      const ownTable = tables.machines[deps.machineId.ownId()];
      listed =
        COMPUTER_USE_PACKAGE in tables.all ||
        (ownTable !== undefined && COMPUTER_USE_PACKAGE in ownTable);
    } catch {
      listed = false;
    }
    if (!listed) {
      throw new RouteError(
        403,
        "plugin_not_enabled",
        `Plugin ${COMPUTER_USE_PACKAGE} is not enabled for Project ${projectId} on this machine.`,
      );
    }

    const inputFiles = parseInputFiles(body.files);
    let stdout = "";
    let stderr = "";
    let exitCode = 0;
    let outputBytes = 0;
    const outputs: ComputerUseRunOutputFile[] = [];

    const { service, probe } = deps.ready();
    await handleComputer(service, probe, args, {
      stdout: { write: (text) => void (stdout += text) },
      stderr: { write: (text) => void (stderr += text) },
      exit: (code) => {
        exitCode = code;
      },
      caller: runAs,
      input: (value) => inputFiles.get(value),
      output: (file) => {
        if (!plainFileName(file.name)) {
          throw new RouteError(
            500,
            "invalid_output_file",
            `'${file.name.slice(0, 64)}' is not a plain file name.`,
          );
        }
        outputBytes += file.data.byteLength;
        if (outputBytes > MAX_OUTPUT_BYTES) {
          throw new RouteError(413, "output_too_large", "Output files exceed size limit.");
        }
        outputs.push({
          name: file.name,
          ...(file.mimeType !== undefined ? { mimeType: file.mimeType } : {}),
          data: Buffer.from(file.data).toString("base64"),
        });
      },
      language,
    });

    const response: ComputerUseRunResponse = {
      exitCode,
      stdout,
      stderr,
      ...(outputs.length > 0 ? { files: outputs } : {}),
    };
    return c.json(response);
  });

  return app;
}
