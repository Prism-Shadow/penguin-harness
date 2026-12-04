import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Opaque, Slot, ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../auth/middleware.js";
import { Config, Log } from "../hmr/capabilities.js";
import type { MiddlewareHandler } from "hono";
import {
  authMiddleware,
  bearerToken,
  jsonOnlyWrites,
  sameOriginWrites,
} from "../auth/middleware.js";
import { AMSP_PREFIX, amspAllowOrigin } from "../amsp/cors.js";
import { HttpError, handleError } from "./errors.js";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { jsonCompression } from "@prismshadow/penguin-library-http/json-compression";
import { jsonValidators } from "@prismshadow/penguin-library-http/json-validators";
import { isAgentImport, MAX_PACKAGE_BYTES } from "../services/agent-zip.js";
import { declined } from "../hmr/hono-seam.js";
import type { Auth, Users } from "@prismshadow/penguin-library-auth";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Settings } from "@prismshadow/penguin-library-setting";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import {
  agentKey,
  carriedClaims,
  checkClaims,
  reachesSession,
  sessionScope,
} from "../auth/session-scope.js";
import type { ScopeLookups } from "../auth/session-scope.js";
import { telemetryRequests } from "../telemetry/http.js";
import type { Telemetry } from "../mechanisms/telemetry.js";

/**
 * The assembled business surface: one request in, one response (or a decline) out.
 *
 * `fetchAs` is the same surface entered as a user already established by other means — the
 * API socket (socket/serve.ts), whose handshake the runtime authenticated and whose owner it
 * checked before the platform ever saw the socket. Those requests carry no cookie, so the
 * gate in front of the routes is not the cookie one but "this user": the routes themselves,
 * their authorization and their errors are identical.
 */
@Interface()
export abstract class Http {
  abstract fetch(request: Opaque<"Request", Request>): Promise<Opaque<"Response", Response>>;
  abstract fetchAs(
    userId: string,
    request: Opaque<"Request", Request>,
  ): Promise<Opaque<"Response", Response>>;
}

export interface HttpSlots {
  /**
   * A route group. `auth: "user"` accepts a cookie or the local API token; `"token"` accepts
   * only the local API token, without renewing cookies; `"none"` is public. `order` is the
   * mount position (a stable number, since Hono matches in order). The code half is the Hono app.
   */
  routes: Slot<
    { prefix: string; auth: "user" | "token" | "none"; order: number },
    Opaque<"Hono", Hono<AppEnv>>
  >;
}

/**
 * The platform's whole HTTP surface, assembled from `HttpModule.routes` contributions: every
 * module that serves requests contributes its groups here as data (prefix, auth, order)
 * and binds the Hono app by id. Adding an endpoint is adding a line to a manifest.
 */
@Module()
export class HttpModule {
  @Use() private readonly config!: Config;
  @Use() private readonly log!: Log;
  @Use() private readonly auth!: Auth;
  @Use() private readonly errors!: Errors;
  @Use() private readonly settings!: Settings;
  @Use() private readonly access!: Access;
  @Use() private readonly users!: Users;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Use() private readonly telemetry?: Telemetry;
  @Provide() http!: Http;
  /**
   * The Sessions a session credential created (`penguin run --agent-id <colleague>`), by id →
   * the creating Agent's key: they count as its own (auth/session-scope.ts). Held for the life
   * of this App; a push or a restart forgets them, and the creator then reaches only its own
   * Agent's sessions again.
   */
  private readonly createdBySession = new Map<string, string>();
  setup({ contributions }: ClassCtx) {
    const routes = [...(contributions.routes ?? [])]
      .map((c) => ({
        id: c.id,
        prefix: c.data.prefix as string,
        auth: c.data.auth as "user" | "token" | "none",
        order: c.data.order as number,
        app: c.code as Hono<AppEnv>,
      }))
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));

    // The HTTP surface, gated on the cookie; and the same surface once per socket user,
    // gated on that user — assembled lazily, since most users never open a socket, and kept,
    // since the one who did opens it on every page load. Hono copies a group's routes into
    // each parent it is mounted on, so mounting the groups twice shares handlers, not state.
    const cookieGated = this.assemble(
      routes,
      authMiddleware(this.auth, this.config.trustProxy),
      false,
    );
    const asUser = new Map<string, Hono<AppEnv>>();
    const enteredAs = (userId: string): Hono<AppEnv> => {
      let app = asUser.get(userId);
      if (app === undefined) {
        app = this.assemble(
          routes,
          async (c, next) => {
            const user = this.users.findById(userId);
            if (user === null) throw new HttpError(401, "unauthorized", "Unknown user.");
            c.set("user", user);
            // The handshake does not say how the cookie behind it was minted, so the most
            // demanding kind is assumed; the routes whose answer turns on the kind never reach
            // here, the socket declines them for HTTP (api/types.ts sessionKindPath).
            c.set("sessionVia", "password");
            await next();
          },
          true,
        );
        asUser.set(userId, app);
      }
      return app;
    };
    this.http = {
      fetch: (request: Request) => Promise.resolve(cookieGated.fetch(request)),
      fetchAs: (userId: string, request: Request) =>
        Promise.resolve(enteredAs(userId).fetch(request)),
    };
  }

  /** The whole surface behind one gate: error handling, logging, body cap, JSON-only writes, the runtime-prefix decline, then every group in order. */
  private assemble(
    routes: { prefix: string; auth: "user" | "token" | "none"; order: number; app: Hono<AppEnv> }[],
    gate: MiddlewareHandler<AppEnv>,
    /** Whether this surface writes the request line: only when nothing in front of it does. */
    logRequests: boolean,
  ): Hono<AppEnv> {
    const errors = this.errors;
    const access = this.access;
    const app = new Hono<AppEnv>();
    app.onError((err, c) => {
      const projectId = attributedProjectId(c, { access });
      errors.record({
        source: "http",
        err,
        ...(projectId !== undefined ? { ctx: { projectId } } : {}),
      });
      return handleError(err, c);
    });
    app.notFound(() => declined());
    // Only the socket's surface writes a request line: an HTTP request reaches the cookie-gated
    // one through the runtime's seam, and the runtime's app has already logged it — once, with
    // the status the client actually got, which for a path declined here is the static tail's
    // answer. Logging it here as well printed every HTTP request twice, a declined static file
    // as a 404 followed by its 200. A socket call never passes the runtime's app, so this is
    // its only line.
    if (logRequests) {
      app.use("*", async (c, next) => {
        const start = performance.now();
        await next();
        this.log.line(
          `${c.req.method} ${c.req.path} ${c.res.status} ${Math.round(performance.now() - start)}ms`,
        );
      });
    }
    // Every JSON answer under the API — this server's own and those it relays from a machine —
    // carries a validator and answers a caller who holds it with a 304 (json-validators.ts), and
    // is compressed for a caller that asks (json-compression.ts). Inside the request line, so it
    // logs the 304; compression outside the validator, so it encodes what the validator kept.
    for (const scope of ["/api/*", "/server/*"]) {
      app.use(scope, jsonCompression());
      app.use(scope, jsonValidators());
    }
    // The same header the host layer puts ahead of its copies of these two checks (src/app.ts):
    // their refusals answer before the Agent API's group runs, and a browser caller must read the
    // code, not a CORS failure.
    app.use(`${AMSP_PREFIX}/*`, amspAllowOrigin);
    let capped: { size: number; mw: MiddlewareHandler } | null = null;
    app.use("/api/*", (c, next) => {
      // An Agent package is uploaded raw, under the package cap. No other request body is
      // capped here: a size refusal could only ever fire on a request the transport was going
      // to fail anyway (the body becomes one string for JSON.parse, and V8 caps a string near
      // 512MB). http/validate.ts readJson names that ceiling when it is hit.
      if (!isAgentImport(c.req.method, c.req.path)) return next();
      const size = MAX_PACKAGE_BYTES;
      if (capped === null || capped.size !== size) {
        capped = {
          size,
          mw: bodyLimit({
            maxSize: size,
            onError: () => {
              throw new HttpError(
                413,
                "payload_too_large",
                `Request body exceeds the ${Math.floor(size / (1024 * 1024))}MB limit.`,
              );
            },
          }),
        };
      }
      return capped.mw(c, next);
    });
    const origins = originRule(this.config);
    app.use("/api/*", sameOriginWrites(origins));
    // A machine's API is reached through this server (machines/proxy.ts), with this server's
    // cookie: the same question, asked here because the hop drops the Origin.
    app.use("/server/*", sameOriginWrites(origins));
    app.use("/api/*", jsonOnlyWrites(origins));
    // Telemetry records both HTTP and socket-entered requests without duplicating request logs.
    if (this.telemetry !== undefined) app.use("*", telemetryRequests(this.telemetry));

    // A group's own auth declaration applies to both HTTP and socket calls, independent of order.
    const authenticate = gate;
    const authenticateToken = authMiddleware(this.auth, this.config.trustProxy, {
      apiTokenOnly: true,
    });
    // The session-credential scope runs right behind the gate that authenticated, once per
    // request like the gate itself: no row of its table is outside /api, so a session
    // credential on a protected group elsewhere (the machine proxy at /server/) stops there.
    const scope = this.sessionScopeGate();
    const once: MiddlewareHandler<AppEnv> = (c, next) =>
      (c.var.user as AppEnv["Variables"]["user"] | undefined) === undefined
        ? gate(c, async () => {
            await scope(c, next);
          })
        : next();
    // Only an actual Bearer may exchange credentials: a cookie an earlier user gate already
    // authenticated (a Remote one included) must not skip this transport check.
    const tokenGate: MiddlewareHandler<AppEnv> = (c, next) =>
      c.var.sessionVia === "token" && bearerToken(c.req.header("authorization")) !== null
        ? next()
        : authenticateToken(c, next);
    for (const r of routes) {
      // The gate sits on each group that asked for it, not once on `/api/*` ahead of the
      // first such group: a contributor picks its own prefix and order, and `auth` has to
      // mean the same thing wherever the group lands — a public group ordered after a
      // protected one stays public, and a protected group outside /api (the machine proxy
      // at /server/) is still protected. The gate is also what puts the user on the context.
      if (r.auth === "user") app.use(`${r.prefix.replace(/\/$/, "")}/*`, once);
      if (r.auth === "token") app.use(`${r.prefix.replace(/\/$/, "")}/*`, tokenGate);
      app.route(r.prefix, r.app);
    }
    return app;
  }

  /**
   * A request made with a session credential passes only the rows of the route table
   * (auth/session-scope.ts), with the identity it claims held to the credential's own; every
   * other request passes untouched. Also where the table's two answers that need the response
   * are applied: a session list keeps only the credential's own sessions, and a Session it
   * creates becomes one of them.
   */
  private sessionScopeGate(): MiddlewareHandler<AppEnv> {
    const created = this.createdBySession;
    const lookups: ScopeLookups = {
      sessionOf: (sessionId) => {
        const row = this.sessionsRepo.findById(sessionId);
        return row === null ? null : { projectId: row.projectId, agentId: row.agentId };
      },
      createdBy: (sessionId) => created.get(sessionId),
    };
    return async (c, next) => {
      const claims = c.var.sessionScope;
      if (claims === undefined) return next();
      const url = new URL(c.req.url);
      const method = c.req.method;
      const decision = sessionScope(method, c.req.path, url.searchParams, claims, lookups);
      if (decision.kind === "deny") throw new HttpError(403, "session_scope", decision.message);
      if (decision.claims !== undefined) {
        const write = method !== "GET" && method !== "HEAD";
        let body: unknown = null;
        if (write && c.req.header("content-type")?.toLowerCase().startsWith("application/json")) {
          // Hono caches the parsed body, so the handler reads the same value again.
          body = await c.req.json().catch(() => null);
        }
        const carried = carriedClaims(decision.claims, url.searchParams, body);
        const refused = checkClaims(carried, claims, lookups, write);
        if (refused !== null) throw new HttpError(403, "session_scope", refused);
      }
      await next();
      if (decision.adoptCreated === true && c.res.status === 201) {
        const answer = (await c.res.clone().json()) as { session?: { sessionId?: unknown } };
        const id = answer.session?.sessionId;
        if (typeof id === "string") created.set(id, agentKey(claims.projectId, claims.agentId));
      }
      if (decision.filterSessions === true && c.res.status === 200) {
        const answer = (await c.res.json()) as { sessions?: { sessionId: string }[] };
        const sessions = (answer.sessions ?? []).filter((s) =>
          reachesSession(claims, s.sessionId, lookups),
        );
        // The page alone: the counts beside it are over rows the credential does not reach.
        c.res = new Response(JSON.stringify({ sessions }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
    };
  }
}
