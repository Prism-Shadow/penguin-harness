import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { Interface, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Opaque, Slot, ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Hono } from "hono";
import { Amr, createAuthContext, type AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { Config, Log } from "../hmr/capabilities.js";
import type { Context, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  authMiddleware,
  bearerToken,
  jsonOnlyWrites,
  sameOriginWrites,
} from "@prismshadow/penguin-library-auth/middleware";
import { AMSP_PREFIX, amspAllowOrigin } from "@prismshadow/penguin-library-platform/amsp/cors";
import {
  HttpError,
  handleError,
  type HttpErrorSink,
} from "@prismshadow/penguin-library-http/errors";
export type { HttpErrorSink };
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import { ownOriginPrefixes } from "./own-origin.js";
import { adoptGroup } from "./foreign-groups.js";
import { upgradeDispatch } from "./upgrade-endpoints.js";
import type { WebSocketUpgrade } from "./upgrade-endpoints.js";
import { attributedProjectId } from "@prismshadow/penguin-library-http/attribution";
import { compress } from "hono/compress";
import { jsonValidators } from "@prismshadow/penguin-library-http/json-validators";
import {
  bodyLimitBytes,
  DEFAULT_ATTACHMENT_MAX_MB,
  DEFAULT_ATTACHMENT_TOTAL_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import { isAgentImport, MAX_PACKAGE_BYTES } from "@prismshadow/penguin-library-agent/agent-zip";
import { declined } from "../hmr/hono-seam.js";
import type { Authenticator } from "@prismshadow/penguin-library-auth";
import type { Users } from "@prismshadow/penguin-library-principal";
import type { ProjectAccessProbe } from "@prismshadow/penguin-library-http/attribution";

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

export interface HttpSlots {
  /**
   * A route group. `auth: "user"` accepts a cookie or the local API token; `"token"` accepts
   * only the local API token, without renewing cookies; `"none"` is public. `order` is the
   * mount position (a stable number, since Hono matches in order). `origin: "own"` says the
   * group judges its callers' origin itself (a caller that is cross-origin by design, such as a
   * browser extension): such groups are mounted ahead of the others and of the same-origin rule
   * for writes, which so never runs for a request one of them answers (http/own-origin.ts). The
   * code half is the Hono app — any copy of Hono: one built with a plugin's own copy is made to
   * hand its errors to the App's handler (http/foreign-groups.ts).
   */
  routes: Slot<
    { prefix: string; auth: "user" | "token" | "none"; order: number; origin?: "own" },
    Opaque<"Hono", Hono<AppEnv>>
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
  /**
   * Where a failed request goes. The first contribution wins; with none, a failed request is
   * answered but not recorded.
   */
  errorSink: Slot<{}, Opaque<"HttpErrorSink", HttpErrorSink>>;
  /**
   * The Project-access question error attribution asks (library/http/attribution.ts). With
   * none, a failed request is recorded unattributed.
   */
  accessProbe: Slot<{}, Opaque<"ProjectAccessProbe", ProjectAccessProbe>>;
  /**
   * Computes the request body cap in bytes for `/api/*`. The first contribution wins; with
   * none, falls back to the built-in default attachment budget.
   */
  bodyLimit: Slot<{}, Opaque<"HttpBodyLimit", () => number>>;
}

/**
 * The platform's whole HTTP surface, assembled from `HttpModule.routes` contributions: every
 * module that serves requests contributes its groups here as data (prefix, auth, order)
 * and binds the Hono app by id. Adding an endpoint is adding a line to a manifest.
 *
 * What it gates with is the {@link Authenticator} contract, and what its error handling asks
 * for — the sink a failed request is recorded to, and the Project-access probe that attributes
 * it — arrive as contributions (`HttpModule.errorSink`, `HttpModule.accessProbe`), not as
 * requirements: the HTTP core needs none of the business groups.
 */
@Module()
export class HttpModule {
  @Use() private readonly config!: Config;
  @Use() private readonly log!: Log;
  @Use() private readonly authenticator!: Authenticator;
  @Use() private readonly users!: Users;
  @Provide() http!: Http;
  /** Where a failed request goes (the first errorSink contribution), undefined when none. */
  private errorSink: HttpErrorSink | undefined;
  /** The access probe error attribution asks, undefined when none. */
  private accessProbe: ProjectAccessProbe | undefined;
  /** Computes the request body cap in bytes, undefined when SettingsModule is absent. */
  private bodyLimit: (() => number) | undefined;
  setup({ contributions }: ClassCtx) {
    this.errorSink = (contributions.errorSink ?? []).at(0)?.code as HttpErrorSink | undefined;
    this.accessProbe = (contributions.accessProbe ?? []).at(0)?.code as
      ProjectAccessProbe | undefined;
    this.bodyLimit = (contributions.bodyLimit ?? []).at(0)?.code as (() => number) | undefined;
    const routes = [...(contributions.routes ?? [])]
      .map((c) => ({
        id: c.id,
        prefix: c.data.prefix as string,
        auth: c.data.auth as "user" | "token" | "none",
        order: c.data.order as number,
        ...(c.data.origin === "own" ? { origin: "own" as const } : {}),
        app: c.code as Hono<AppEnv>,
      }))
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    for (const r of routes) adoptGroup(r.app);
    const upgrade = upgradeDispatch(
      (contributions.upgrades ?? []).map((c) => ({
        id: c.id,
        prefix: c.data.prefix as string,
        auth: c.data.auth === "user" ? ("user" as const) : ("none" as const),
        code: c.code as WebSocketUpgrade,
      })),
      {
        authenticator: this.authenticator,
        rule: originRule(this.config),
        log: (line) => this.log.info(line),
      },
    );

    // The HTTP surface, gated on the cookie; and the same surface once per socket user,
    // gated on that user — assembled lazily, since most users never open a socket, and kept,
    // since the one who did opens it on every page load. Hono copies a group's routes into
    // each parent it is mounted on, so mounting the groups twice shares handlers, not state.
    const cookieGated = this.assemble(
      routes,
      authMiddleware(this.authenticator, this.config.trustProxy),
    );
    const asUser = new Map<string, Hono<AppEnv>>();
    const enteredAs = (userId: string): Hono<AppEnv> => {
      let app = asUser.get(userId);
      if (app === undefined) {
        app = this.assemble(routes, async (c, next) => {
          const user = this.users.findById(userId);
          if (user === null) throw new HttpError(401, "unauthorized", "Unknown user.");
          c.set("user", Object.freeze({ ...user }));
          // The socket handshake proves an interactive cookie session without forwarding a
          // specific factor, so `amr: ["human"]` satisfies human checks while failing closed for
          // concrete factors like "totp".
          c.set("authContext", createAuthContext(user.userId, user.isAdmin, Amr.HUMAN));
          c.set("amr", Amr.HUMAN);
          // Runtime compatibility for pre-existing third-party plugin bundles reading sessionVia.
          (c as unknown as { set(key: string, value: unknown): void }).set(
            "sessionVia",
            "password",
          );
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
    const sink = this.errorSink;
    const probe = this.accessProbe;
    const app = new Hono<AppEnv>();
    app.onError((err, c) => {
      if (sink !== undefined) {
        // A broken sink or probe must not take over the response: the caller is owed the
        // error the handler threw, recorded or not.
        try {
          const projectId =
            probe !== undefined ? attributedProjectId(c, { access: probe }) : undefined;
          void Promise.resolve(
            sink.record({
              source: "http",
              err,
              ...(projectId !== undefined ? { ctx: { projectId } } : {}),
            }),
          ).catch(() => {});
        } catch {
          // The failure is the sink's own; the response below stands.
        }
      }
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
      app.use(scope, compress({ contentTypeFilter: /^application\/json\b/i }));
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
        : (this.bodyLimit?.() ??
          bodyLimitBytes({
            attachmentMaxMb: DEFAULT_ATTACHMENT_MAX_MB,
            attachmentTotalMb: DEFAULT_ATTACHMENT_TOTAL_MB,
          }));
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
    // Track host-verified contexts privately rather than inferring auth state from Hono's c.var map.
    const verified = new WeakMap<Context<AppEnv>, "user" | "token">();
    const authenticate: MiddlewareHandler<AppEnv> = (c, next) =>
      gate(c, async () => {
        const isBearerToken =
          c.var.amr?.isToken === true && bearerToken(c.req.header("authorization")) !== null;
        verified.set(c, isBearerToken ? "token" : "user");
        await next();
      });
    const rawAuthenticateToken = authMiddleware(this.authenticator, this.config.trustProxy, {
      apiTokenOnly: true,
    });
    const authenticateToken: MiddlewareHandler<AppEnv> = (c, next) =>
      rawAuthenticateToken(c, async () => {
        verified.set(c, "token");
        await next();
      });
    const once: MiddlewareHandler<AppEnv> = (c, next) =>
      verified.has(c) ? next() : authenticate(c, next);
    // Only an actual Bearer may exchange credentials: a cookie an earlier user gate already
    // authenticated (a Remote one included) must not skip this transport check.
    const tokenGate: MiddlewareHandler<AppEnv> = (c, next) =>
      verified.get(c) === "token" ? next() : authenticateToken(c, next);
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
