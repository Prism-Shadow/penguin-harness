import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Opaque, Slot, ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { Config, Log } from "../hmr/capabilities.js";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  authMiddleware,
  bearerToken,
  jsonOnlyWrites,
  sameOriginWrites,
} from "@prismshadow/penguin-library-auth/middleware";
import { AMSP_PREFIX, amspAllowOrigin } from "../amsp/cors.js";
import { HttpError, handleError } from "@prismshadow/penguin-library-http/errors";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { ownOriginPrefixes } from "./own-origin.js";
import { adoptGroup } from "./foreign-groups.js";
import { upgradeDispatch } from "./upgrade-endpoints.js";
import type { WebSocketUpgrade } from "./upgrade-endpoints.js";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { jsonCompression } from "@prismshadow/penguin-library-http/json-compression";
import { jsonValidators } from "@prismshadow/penguin-library-http/json-validators";
import { bodyLimitBytes } from "@prismshadow/penguin-library-setting/attachment-limits";
import { isAgentImport, MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import { declined } from "../hmr/hono-seam.js";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { Users } from "@prismshadow/penguin-library-principal";
import type { Access } from "@prismshadow/penguin-library-project";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Settings } from "@prismshadow/penguin-library-setting";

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
  /**
   * Hands a WebSocket upgrade to the contributed endpoint (`HttpModule.upgrades`) whose prefix
   * covers its path most specifically — checking the handshake's Origin and session cookie first
   * for an `auth: "user"` one (http/upgrade-endpoints.ts) — and answers true; false when none
   * covers it, leaving the socket untouched. The runtime asks this per upgrade of the generation
   * current at that moment (hmr/upgrade-seam.ts): a socket cannot cross the HTTP seam, so this is
   * the in-process half.
   */
  abstract upgrade(
    request: Opaque<"IncomingMessage", IncomingMessage>,
    socket: Opaque<"Duplex", Duplex>,
    head: Opaque<"Buffer", Buffer>,
  ): boolean;
  /**
   * Whether a write to `path` may reach a route group that judges its callers' origin itself
   * (`origin: "own"`): what the runtime's copy of the same-origin check, in front of the seam,
   * lets through for this generation's exact one to decide (http/own-origin.ts, app.ts).
   */
  abstract ownOrigin(path: string): boolean;
}

export type { UpgradeCaller, WebSocketUpgrade } from "./upgrade-endpoints.js";

/**
 * A route group's router, as the host hands it to a contributing module: the host's own copy of
 * Hono, typed for the app's environment (`AppEnv` — the signed-in user, how the session was
 * established). A plugin never builds one: it mounts its handlers onto the group the host
 * passes (see {@link RouteMount}), so the whole surface runs on one Hono copy and a plugin's
 * bundle carries none.
 */
export type RouteGroup = Hono<AppEnv>;

/**
 * The code half of an `HttpModule.mounts` contribution: mounts the group's handlers onto the
 * router the host hands it — `this.mounts = mountMyRoutes(deps)` in `setup()`, where
 * `mountMyRoutes` fills the group it receives and returns nothing. The host builds every group
 * with its own Hono copy and calls the mount with it, so a plugin imports no `hono` at all
 * (the route helpers it needs — the error type, the body and query readers, the human gate —
 * come from `@prismshadow/penguin-server/plugin`).
 *
 * The mount fills the group synchronously: the surface is assembled the moment `setup()`
 * returns, so a mount that returned a promise would fill a group nobody serves. TypeScript
 * cannot refuse one (a promise-returning function is assignable to a void-returning one), so
 * the host checks the mount's return and refuses it loudly (http/app.ts).
 */
export type RouteMount = (group: RouteGroup) => void;

export interface HttpSlots {
  /**
   * A route group contributed as the Hono app itself — the older contract, kept so a plugin
   * compiled against this face never hands an older host anything new to mount: the app — any
   * copy of Hono, one a plugin's bundle built included — is what the host mounts, and its
   * default error handler is made to hand errors to the App's handler (http/foreign-groups.ts).
   * `auth: "user"` accepts a cookie or the local API token; `"token"` accepts only the local
   * API token, without renewing cookies; `"none"` is public. `order` is the mount position (a
   * stable number, since Hono matches in order). `origin: "own"` says the group judges its
   * callers' origin itself (a caller that is cross-origin by design, such as a browser
   * extension): such groups are mounted ahead of the others and of the same-origin rule for
   * writes, which so never runs for a request one of them answers (http/own-origin.ts).
   * New contributions use {@link mounts} instead, where the host builds the group.
   */
  routes: Slot<
    { prefix: string; auth: "user" | "token" | "none"; order: number; origin?: "own" },
    Opaque<"Hono", Hono<AppEnv>>
  >;
  /**
   * A route group the host builds: the code half is a {@link RouteMount} — the host builds the
   * group with its own Hono copy and the mount fills it, so the whole surface runs on one Hono
   * copy and a plugin's bundle carries none. The data half matches {@link routes} (prefix, auth,
   * order, origin), and the two slots feed one assembled surface: every contribution from either
   * is mounted in `order`. A platform older than this slot drops a contribution naming it
   * (plugin/unsatisfied.ts) rather than crashing on it — that drop is why a mount lives in its
   * own slot instead of reusing `routes`.
   */
  mounts: Slot<
    { prefix: string; auth: "user" | "token" | "none"; order: number; origin?: "own" },
    Opaque<"RouteMount", RouteMount>
  >;
  /**
   * A WebSocket endpoint: the upgrades whose path `prefix` covers (that path, or below it;
   * `:name` segments match any one segment) are handed to the code half. `auth: "user"` has the
   * host check the handshake's Origin and session cookie first and hand the endpoint the user;
   * `"none"` hands it the bare request, and the endpoint checks the Origin and its own credential
   * itself (http/upgrade-endpoints.ts). The runtime's own upgrades (a terminal's stream, the API
   * socket) are never offered here.
   */
  upgrades: Slot<
    { prefix: string; auth: "none" | "user" },
    Opaque<"WebSocketUpgrade", WebSocketUpgrade>
  >;
}

/**
 * The platform's whole HTTP surface, assembled from `HttpModule.routes` and `HttpModule.mounts`
 * contributions: every module that serves requests contributes its groups here as data (prefix,
 * auth, order) and binds the code half by id — the app itself on `routes`, a mount the host
 * hands the group to on `mounts`. Adding an endpoint is adding a line to a manifest.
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
  @Provide() http!: Http;
  setup({ contributions }: ClassCtx) {
    const routes = [
      ...(contributions.routes ?? []).map((c) => ({
        id: c.id,
        prefix: c.data.prefix as string,
        auth: c.data.auth as "user" | "token" | "none",
        order: c.data.order as number,
        ...(c.data.origin === "own" ? { origin: "own" as const } : {}),
        // The older contract: the code half IS the app — any copy of Hono, one a plugin's
        // bundle built included — and its errors are adopted below.
        app: c.code as Hono<AppEnv>,
      })),
      ...(contributions.mounts ?? []).map((c) => {
        const group = new Hono<AppEnv>();
        // A mount fills the group this copy builds, synchronously: the surface is assembled
        // the moment this setup returns, so a mount that returned a promise would fill a
        // group nobody serves. TypeScript cannot refuse one (a promise-returning function is
        // assignable to a void-returning one), so the return is checked here — null-safely,
        // and with the refused promise caught before the refusal is raised, so a rejected
        // async mount never surfaces as an unhandled rejection on top of the error below.
        const returned = (c.code as RouteMount)(group);
        if (
          returned !== null &&
          returned !== undefined &&
          typeof (returned as { then?: unknown }).then === "function"
        ) {
          Promise.resolve(returned).catch(() => {});
          throw new Error(
            `route mount '${c.id}' returned a promise — a mount fills its group synchronously; make the function non-async (HttpModule.mounts)`,
          );
        }
        return {
          id: c.id,
          prefix: c.data.prefix as string,
          auth: c.data.auth as "user" | "token" | "none",
          order: c.data.order as number,
          ...(c.data.origin === "own" ? { origin: "own" as const } : {}),
          app: group,
        };
      }),
    ].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    for (const r of routes) adoptGroup(r.app);
    const upgrade = upgradeDispatch(
      (contributions.upgrades ?? []).map((c) => ({
        id: c.id,
        prefix: c.data.prefix as string,
        auth: c.data.auth === "user" ? ("user" as const) : ("none" as const),
        code: c.code as WebSocketUpgrade,
      })),
      { auth: this.auth, rule: originRule(this.config), log: (line) => this.log.info(line) },
    );

    // The HTTP surface, gated on the cookie; and the same surface once per socket user,
    // gated on that user — assembled lazily, since most users never open a socket, and kept,
    // since the one who did opens it on every page load. Hono copies a group's routes into
    // each parent it is mounted on, so mounting the groups twice shares handlers, not state.
    const cookieGated = this.assemble(routes, authMiddleware(this.auth, this.config.trustProxy));
    const asUser = new Map<string, Hono<AppEnv>>();
    const enteredAs = (userId: string): Hono<AppEnv> => {
      let app = asUser.get(userId);
      if (app === undefined) {
        app = this.assemble(routes, async (c, next) => {
          const user = this.users.findById(userId);
          if (user === null) throw new HttpError(401, "unauthorized", "Unknown user.");
          c.set("user", user);
          // The handshake does not say how the cookie behind it was minted, so the most
          // demanding kind is assumed; the routes whose answer turns on the kind never reach
          // here, the socket declines them for HTTP (api/types.ts sessionKindPath).
          c.set("sessionVia", "password");
          await next();
        });
        asUser.set(userId, app);
      }
      return app;
    };
    this.http = {
      fetch: (request: Request) => Promise.resolve(cookieGated.fetch(request)),
      fetchAs: (userId: string, request: Request) =>
        Promise.resolve(enteredAs(userId).fetch(request)),
      upgrade: (request: IncomingMessage, socket: Duplex, head: Buffer) =>
        upgrade(request, socket, head),
      ownOrigin: ownOriginPrefixes(routes),
    };
  }

  /**
   * The whole surface behind one gate: error handling, logging, body cap, the groups that judge
   * their callers' origin themselves, the same-origin and JSON-only write checks, the
   * runtime-prefix decline, then every other group in order.
   */
  private assemble(
    routes: {
      prefix: string;
      auth: "user" | "token" | "none";
      order: number;
      origin?: "own";
      app: Hono<AppEnv>;
    }[],
    gate: MiddlewareHandler<AppEnv>,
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
    app.use("*", async (c, next) => {
      const start = performance.now();
      await next();
      this.log.info(
        `${c.req.method} ${c.req.path} ${c.res.status} ${Math.round(performance.now() - start)}ms`,
      );
    });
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
      // An Agent package is uploaded raw, under the package cap rather than the attachment budget.
      const size = isAgentImport(c.req.method, c.req.path)
        ? MAX_PACKAGE_BYTES
        : bodyLimitBytes(this.settings.getAttachmentLimitsMb());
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

    // A group's own auth declaration applies to both HTTP and socket calls, independent of order.
    const authenticate = gate;
    const authenticateToken = authMiddleware(this.auth, this.config.trustProxy, {
      apiTokenOnly: true,
    });
    const once: MiddlewareHandler<AppEnv> = (c, next) =>
      (c.var.user as AppEnv["Variables"]["user"] | undefined) === undefined
        ? authenticate(c, next)
        : next();
    // Only an actual Bearer may exchange credentials: a cookie an earlier user gate already
    // authenticated (a Remote one included) must not skip this transport check.
    const tokenGate: MiddlewareHandler<AppEnv> = (c, next) =>
      c.var.sessionVia === "token" && bearerToken(c.req.header("authorization")) !== null
        ? next()
        : authenticateToken(c, next);
    const mount = (r: (typeof routes)[number]) => {
      // Each group keeps its own gate, including protected prefixes outside /api.
      if (r.auth === "user") app.use(`${r.prefix.replace(/\/$/, "")}/*`, once);
      if (r.auth === "token") app.use(`${r.prefix.replace(/\/$/, "")}/*`, tokenGate);
      app.route(r.prefix, r.app);
    };

    // The groups that judge their callers' origin themselves (`origin: "own"`) go ahead of the
    // same-origin rule, each behind its own copy of the JSON-only one: a request one of them
    // answers never meets the same-origin check, while anything else under their prefixes —
    // another method, a path the group does not serve — falls through to it like every other
    // write (http/own-origin.ts).
    for (const r of routes) {
      if (r.origin !== "own") continue;
      app.use(`${r.prefix.replace(/\/$/, "")}/*`, jsonOnlyWrites(origins));
      mount(r);
    }
    app.use("/api/*", sameOriginWrites(origins));
    // A machine's API is reached through this server (machines/proxy.ts), with this server's
    // cookie: the same question, asked here because the hop drops the Origin.
    app.use("/server/*", sameOriginWrites(origins));
    app.use("/api/*", jsonOnlyWrites(origins));
    for (const r of routes) if (r.origin !== "own") mount(r);
    return app;
  }
}
