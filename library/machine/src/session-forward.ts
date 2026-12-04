/**
 * Session-level requests for a Session that another machine holds (PRN-003). A request to
 * `/api/sessions/:sessionId/…` names only the Session; this server looks up the machine that
 * holds it (machines/session-index.ts) and forwards the request there the same way
 * `/server/<machineId>/api/…` does: the same identity, the same header rules, and streams over
 * the socket only (machines/proxy.ts). It adds a route and changes none: the prefix keeps
 * working, and a client that already names the machine sees no difference.
 *
 * It stands in front of the Session routes and steps aside for everything that is not its
 * business:
 *  - a Session in this server's own index belongs to this server, whatever any machine holds,
 *    so an id that a machine happened to mint as well resolves here first;
 *  - a caller who is not an admin never reaches a machine (the proxy is for admins only) and
 *    gets the Session routes' own 404, which says nothing about what exists elsewhere;
 *  - an id that no machine holds falls through to that same 404.
 *
 * Two answers are its own. 503 `not_connected` when the machine holding the Session is known
 * and not connected, with the machine in `details` so that a page can say which machine it is.
 * And 502 `machine_refused` when the machine turns this server's session away (401 or 403): a
 * client reads a 401 on a path without a machine prefix as its own sign-out (web
 * api/client.ts), and a machine's refusal must never sign anyone out of this server.
 */
import { offlineHistory } from "./offline-history.js";
import { Hono } from "hono";
import type { Context } from "hono";
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { errorBody } from "@prismshadow/penguin-library-http/errors";
import type { SseRevocation } from "@prismshadow/penguin-library-trace/history-stream";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { Access } from "@prismshadow/penguin-library-project";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import { withSessionProjectScope } from "@prismshadow/penguin-library-session/repos/sessions";
import type { MachineAnswers } from "./answer-cache.js";
import type { MachineEventHub } from "./event-hub.js";
import type { HistoryCaller, MachineHistory } from "./history-routes.js";
import type { MachineSockets } from "./machine-sockets.js";
import { forwardToMachine } from "./proxy.js";
import type { MachinesService } from "./service.js";
import { SessionMachineIndex } from "./session-index.js";
import type { MachineCandidate, SilentMachine } from "./session-index.js";
import { MachineSocketRelay } from "./socket-relay.js";

/** What the forward needs of the machines service. */
export type SessionForwardMachines = Pick<
  MachinesService,
  "proxyTarget" | "projectApis" | "noteApiSeen"
>;

/** The Session-level path itself, without a sub-resource: what a DELETE of the Session addresses. */
const SESSION_PATH = /^\/api\/sessions\/[^/]+\/?$/;

/** An error answer in the API's shape, naming the machine it is about. */
function machineError(
  status: number,
  code: string,
  message: string,
  machineId: string,
  alias: string | null,
): Response {
  const details = { machineId, ...(alias !== null ? { alias } : {}) };
  return Response.json(errorBody(code, message, details), { status });
}

/**
 * The answer when no machine was found to hold a Session and some that could did not say: not
 * "no such Session" — this server only could not ask them. The first is named as every machine
 * error names its machine; several are listed as well.
 */
function noAnswer(sessionId: string, silent: readonly SilentMachine[]): Response {
  const [first] = silent;
  const names = silent.map((machine) => machine.alias).join(", ");
  return Response.json(
    errorBody(
      "machine_no_answer",
      `Session ${sessionId} may be on ${silent.length === 1 ? "the machine" : "one of the machines"} ${names}, which did not answer in time.`,
      {
        machineId: first!.machineId,
        alias: first!.alias,
        ...(silent.length > 1
          ? {
              machineIds: silent.map((machine) => machine.machineId).join(","),
              aliases: names,
            }
          : {}),
      },
    ),
    { status: 503 },
  );
}

/** The answer when the machine holding a Session will not show it to this server (`403 session_forbidden`). */
function forbidden(sessionId: string, machineId: string, alias: string | null): Response {
  return machineError(
    403,
    "session_forbidden",
    `The machine holding session ${sessionId} does not let this server read it.`,
    machineId,
    alias,
  );
}

/** The code and message of an error body in the API's shape; empty for anything else. */
function errorOf(text: string): { code?: string; message?: string } {
  try {
    const error = (JSON.parse(text) as { error?: { code?: unknown; message?: unknown } } | null)
      ?.error;
    return {
      ...(typeof error?.code === "string" ? { code: error.code } : {}),
      ...(typeof error?.message === "string" ? { message: error.message } : {}),
    };
  } catch {
    return {};
  }
}

/** The routing of Session-level requests to machines, over one generation's index and relay. */
export class SessionForward {
  constructor(
    private readonly deps: {
      machines: SessionForwardMachines;
      index: SessionMachineIndex;
      relay: MachineSocketRelay;
      /**
       * The hub's own history answers (history-routes.ts), asked before the machine is; told when
       * the machine says the Session is gone, so its copy goes too.
       */
      history?: Pick<MachineHistory, "answer"> & Partial<Pick<MachineHistory, "sessionDeleted">>;
      /** The answers this generation keeps of its machines' reads (answer-cache.ts). */
      answers?: MachineAnswers;
    },
  ) {}

  /**
   * Forwards `request` to the machine that holds `sessionId`, looking among the machines of
   * `projectIds` (the Projects the caller can open) when the index does not know it yet. Null
   * when every machine asked answered that it holds no such Session (the local routes then say
   * `session_not_found`); 503 `machine_no_answer` when some that could hold it did not answer;
   * otherwise the machine's answer, or this server's own reason why there is none.
   */
  async forward(
    request: Request,
    sessionId: string,
    projectIds: readonly string[],
    /**
     * Who asks: the hub's history answers bind a held window to its reader and its sign-in, and
     * a read's kept answer is this reader's own (answer-cache.ts).
     */
    caller?: Omit<HistoryCaller, "projectId">,
  ): Promise<Response | null> {
    const { index, machines, relay, answers } = this.deps;
    let fleet: Promise<MachineCandidate[]> | null = null;
    const fleetOf = () => (fleet ??= this.#fleet(projectIds));
    const url = new URL(request.url);
    if (
      request.method === "GET" &&
      url.pathname.endsWith("/history") &&
      url.searchParams.get("cached") === "1"
    ) {
      const place = index.lookup(sessionId);
      if (place !== null && projectIds.includes(place.projectId)) {
        const saved = await this.deps.history?.answer(
          request,
          { machineId: place.machineId, remotePath: url.pathname },
          { userId: caller?.userId ?? "", ...caller, projectId: place.projectId },
        );
        if (saved) return saved;
      }
      return offlineHistory(request, async () => null, caller?.revocation?.());
    }
    const { place, silent, refused } = await index.resolve(sessionId, fleetOf);
    if (place === null) {
      // A machine that holds it and will not show it: the refusal, as it said it.
      if (refused.length > 0) return forbidden(sessionId, refused[0]!.machineId, refused[0]!.alias);
      return silent.length === 0 ? null : noAnswer(sessionId, silent);
    }
    const { machineId } = place;
    const aliasOf = async () =>
      (await fleetOf()).find((machine) => machine.machineId === machineId)?.alias ?? null;
    const pathname = new URL(request.url).pathname;

    // The Session's history is this server's to answer, from its copy of the machine's lines,
    // connected or not (a stream waits for the machine and says so).
    const own =
      (await this.deps.history?.answer(
        request,
        { machineId, remotePath: pathname },
        { userId: caller?.userId ?? "", ...caller, projectId: place.projectId },
      )) ?? null;
    if (own !== null) return own;

    const target = await machines.proxyTarget(machineId);
    if (target === null) {
      return machineError(
        503,
        "not_connected",
        `The machine holding session ${sessionId} is not connected.`,
        machineId,
        await aliasOf(),
      );
    }
    const answer = await forwardToMachine(
      request,
      { machineId, remotePath: pathname },
      target,
      relay,
      (id, outcome) => machines.noteApiSeen(id, outcome),
      answers !== undefined && caller !== undefined
        ? { answers, readerId: caller.userId }
        : undefined,
    );

    if (answer.status === 401 || answer.status === 403) {
      const { code, message } = errorOf(await answer.text().catch(() => ""));
      // The machine knows the Session and will not show it to this server: not a deletion, and
      // not this server's session refused either.
      if (answer.status === 403 && code === "session_forbidden") {
        return forbidden(sessionId, machineId, await aliasOf());
      }
      return machineError(
        502,
        "machine_refused",
        `The machine holding session ${sessionId} refused this server's session (${answer.status})${
          message !== undefined ? `: ${message}` : "."
        }`,
        machineId,
        await aliasOf(),
      );
    }
    if (answer.status === 404) {
      // A Session never moves to another machine, so its own machine saying it has no such
      // Session means it was deleted there. The next request for the id asks again.
      const said = await answer.text();
      if (errorOf(said).code === "session_not_found") {
        index.forget(sessionId, machineId);
        this.deps.history?.sessionDeleted?.(machineId, sessionId);
      }
      // The body was read whole, so the upstream's framing headers no longer describe it.
      const headers = new Headers(answer.headers);
      headers.delete("content-length");
      headers.delete("transfer-encoding");
      return new Response(said, { status: 404, headers });
    }
    if (request.method === "DELETE" && answer.ok && SESSION_PATH.test(pathname)) {
      index.forget(sessionId, machineId);
      this.deps.history?.sessionDeleted?.(machineId, sessionId);
    }
    return answer;
  }

  /** Every machine of `projectIds`, once each, with a client to its API while it is connected. */
  async #fleet(projectIds: readonly string[]): Promise<MachineCandidate[]> {
    const fleet = new Map<string, MachineCandidate>();
    for (const projectId of projectIds) {
      for (const machine of await this.deps.machines.projectApis(projectId)) {
        if (!fleet.has(machine.machineId)) fleet.set(machine.machineId, machine);
      }
    }
    return [...fleet.values()];
  }
}

/** MachineSessionForward: what the machines module provides for the forward route below. */
@Interface("@prismshadow/penguin-server#MachineSessionForward")
export abstract class MachineSessionForward {
  /**
   * Forwards `request` to the machine that holds `sessionId`, looking among the machines of
   * `projectIds` (the Projects the caller can open) when the index does not know it yet. Null
   * when every machine asked answered that it holds no such Session (the local routes then say
   * `session_not_found`); 503 `machine_no_answer` when some that could hold it did not answer;
   * otherwise the machine's answer, or this server's own reason why there is none.
   */
  abstract forward(
    request: Request,
    sessionId: string,
    projectIds: readonly string[],
    caller?: Omit<HistoryCaller, "projectId">,
  ): Promise<Response | null>;
}

/**
 * The forward over one platform generation's socket cache and event hub: the index is fed by
 * the machines' own events, and streams ride the sockets that the proxy's streams use.
 */
export function machineSessionForward(
  machines: SessionForwardMachines,
  shared: {
    sockets: MachineSockets;
    events: MachineEventHub;
    history?: Pick<MachineHistory, "answer"> & Partial<Pick<MachineHistory, "sessionDeleted">>;
    answers?: MachineAnswers;
  },
  log: (line: string) => void = () => undefined,
): SessionForward {
  const index = new SessionMachineIndex();
  shared.events.tap((machineId, data) => index.hear(machineId, data));
  return new SessionForward({
    machines,
    index,
    relay: new MachineSocketRelay(log, shared),
    ...(shared.history !== undefined ? { history: shared.history } : {}),
    ...(shared.answers !== undefined ? { answers: shared.answers } : {}),
  });
}

/**
 * The route group in front of the Session routes. `/:sessionId/*` matches the Session's own
 * path as well as every path under it.
 */
function ensureVaryHostProject(headers: Headers): void {
  const existing = headers.get("vary");
  if (
    existing !== null &&
    existing.split(",").some((part) => part.trim().toLowerCase() === "x-penguin-host-project")
  ) {
    return;
  }
  headers.append("vary", "x-penguin-host-project");
}

function finalizeVaryHostProject(c: Context<AppEnv>): void {
  try {
    ensureVaryHostProject(c.res.headers);
  } catch {
    const headers = new Headers(c.res.headers);
    ensureVaryHostProject(headers);
    c.res = new Response(c.res.body, {
      status: c.res.status,
      statusText: c.res.statusText,
      headers,
    });
  }
}

export function sessionForwardRoutes(deps: {
  sessions: Pick<SessionIndex, "findById">;
  access: Pick<Access, "accessibleProjectIds">;
  forward: Pick<SessionForward, "forward">;
  /** The sign-in behind a request, for a history stream to be held against (http/sse.ts). */
  revocation?: (c: Context<AppEnv>) => SseRevocation;
}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.use("/:sessionId/*", async (c, next) => {
    c.header("vary", "x-penguin-host-project", { append: true });
    const sessionId = c.req.param("sessionId");
    const hostProjectHeader = c.req.header("x-penguin-host-project");
    if (hostProjectHeader !== undefined) {
      let expectedProject: string;
      try {
        expectedProject = decodeURIComponent(hostProjectHeader);
      } catch {
        return c.json(
          errorBody("session_not_found", "Session does not exist or you do not have access."),
          { status: 404, headers: { vary: "x-penguin-host-project" } },
        );
      }
      const local = deps.sessions.findById(sessionId);
      const user = c.var.user;
      if (local === null || local.projectId !== expectedProject) {
        return c.json(
          errorBody("session_not_found", "Session does not exist or you do not have access."),
          { status: 404, headers: { vary: "x-penguin-host-project" } },
        );
      }
      if (!deps.access.accessibleProjectIds(user.userId).includes(expectedProject)) {
        if (user.isAdmin === true) {
          return c.json(errorBody("session_forbidden", "This account may not read this Session."), {
            status: 403,
            headers: { vary: "x-penguin-host-project" },
          });
        }
        return c.json(
          errorBody("session_not_found", "Session does not exist or you do not have access."),
          { status: 404, headers: { vary: "x-penguin-host-project" } },
        );
      }
      await withSessionProjectScope(sessionId, expectedProject, () => next());
      finalizeVaryHostProject(c);
      return;
    }
    const user = c.var.user;
    if (!user.isAdmin || deps.sessions.findById(sessionId) !== null) {
      await next();
      finalizeVaryHostProject(c);
      return;
    }
    const answer = await deps.forward.forward(
      c.req.raw,
      sessionId,
      deps.access.accessibleProjectIds(user.userId),
      {
        userId: user.userId,
        ...(deps.revocation !== undefined ? { revocation: () => deps.revocation!(c) } : {}),
      },
    );
    if (answer !== null) {
      const headers = new Headers(answer.headers);
      ensureVaryHostProject(headers);
      return new Response(answer.body, { status: answer.status, headers });
    }
    await next();
    finalizeVaryHostProject(c);
  });
  return app;
}
