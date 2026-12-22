/**
 * /api/hmr/*: the hot-update surface, declared and contributed like every other route group.
 *
 * What a push IS — its body, the outcome it answers with, what happens when the pushed
 * generation cannot become current — is the mechanism's, in packages/hmr's main.ts
 * (`upgradeEndpoint`). What is here is the product's: the network gate, who may push, and
 * what clients are told when a version lands. The cookie / API-token gate is the platform's
 * usual middleware, applied after the network gate; admin is checked on top.
 *
 * Because the group is the platform's, a generation that does not serve it would leave
 * the installation with no way to push another — so a push is refused before commit when
 * its generation does not answer here (`admitsUpgradeRoute`).
 */
import path from "node:path";
import { Hono, type Context } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { sameStoreSelection, type UpgradeOutcome } from "@prismshadow/penguin-hmr";
import { authMiddleware } from "@prismshadow/penguin-library-auth/middleware";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Auth } from "@prismshadow/penguin-library-auth";
import {
  consumePreparedSelection,
  inspectCarriedSelection,
  residentCarriedImageOf,
  type ResidentHostSnapshot,
} from "@prismshadow/penguin-library-bootstrap/carried-store";
import { HttpError, handleError } from "@prismshadow/penguin-library-http/errors";
import { mediaType } from "@prismshadow/penguin-library-http/media-type";
import { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
import { badRequest, readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import { unpackedAssetsDir } from "./asset-archives.js";
import { Channels, Config, Hmr, HmrControl, RESIDENT_HOST_RESOURCE_ID } from "./capabilities.js";
import { acceptsLeavingOut, answerPush, openPushSlip } from "./push-plugins.js";
import type { Resources } from "@prismshadow/penguin-core/kernel";
import type { ServerConfig } from "../config.js";
import type { ChannelHub } from "@prismshadow/penguin-library-session/runtime/channel";
import type { HmrControlApi } from "./capabilities.js";

/** Bind addresses considered safe by default; anything else needs HTTPS. */
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

export interface HmrRouteDeps {
  control: HmrControlApi;
  /** The platform's auth, applied here after the network gate rather than by the group's `auth: "user"`, so a plaintext public bind is refused before any credential is looked at. */
  auth: Auth;
  config: Pick<ServerConfig, "root" | "host" | "trustProxy">;
  channels: Pick<ChannelHub, "broadcast">;
  /** Where a push's slip is registered for the generation it boots (push-plugins.ts). */
  resources: Resources;
  /** Currently live assets directory, so pre-warming never touches active immutable bytes. */
  assetsDir?: () => string | null;
}

export function hmrRoutes(deps: HmrRouteDeps): Hono<AppEnv> {
  const routes = new Hono<AppEnv>();

  routes.use("*", async (c, next) => {
    // Dangerous-network off: hot APIs load and run code, so on a non-loopback
    // bind (e.g. 0.0.0.0) without HTTPS they answer 403. There is no override
    // via the request itself — see the header note below.
    if (!LOOPBACK_HOSTS.has(deps.config.host.toLowerCase())) {
      // `x-forwarded-proto` is caller-supplied and UNTRUSTED by default: anyone who can
      // reach this bind at all can set it to `https` and walk straight through this gate
      // while actually speaking plaintext HTTP (the gate exists precisely for the case
      // where the caller is not a trusted party). Only a request's own URL scheme (real
      // TLS terminated by this process) counts unless the deployment explicitly says a
      // reverse proxy is in front and strips/overwrites the header itself
      // (PENGUIN_TRUST_PROXY=1 / config.trustProxy) — the same opt-in a real proxy setup
      // requires anyway. Even then only one value counts: a list (`https, http`, an appending
      // proxy's) or anything but `http`/`https` leaves the request's own scheme.
      if (new URL(publicOriginOf(c, deps.config.trustProxy)).protocol !== "https:") {
        throw new HttpError(
          403,
          "hmr_disabled",
          "Hot platform APIs are disabled on a non-loopback bind without HTTPS. " +
            "Serve over HTTPS to enable them.",
        );
      }
    }
    await next();
  });
  // Then the platform's cookie / API-token gate, and admin on top.
  routes.use("*", authMiddleware(deps.auth, deps.config.trustProxy));
  routes.use("*", async (c, next) => {
    if (!c.var.user.isAdmin) {
      throw new HttpError(403, "forbidden", "Hot platform APIs are admin-only.");
    }
    await next();
  });

  // What the store lacks of these blobs, so the push that follows carries only those. A
  // pusher that gets a 404 here is talking to a generation older than the probe and sends
  // everything inline, as it always did. The answer is the mechanism's, like the push's.
  routes.post("/assets/probe", (c) => deps.control.endpoint(c.req.raw));
  // One blob, raw, under its sha256; a push then names it instead of carrying it.
  routes.put("/blobs/:sha", (c) => deps.control.endpoint(c.req.raw));

  // THE ONE upgrade endpoint: platform + cli + web move together, atomically — there is no
  // route that updates any of the three alone. The body and the answer are the mechanism's
  // (packages/hmr); live clients (browser tabs AND the desktop window) are told to reload
  // once a version actually lands.
  //
  // A build that cannot run every installed plugin is refused unless the pusher accepted that
  // (push-plugins.ts). Pushes are taken one at a time here: the slip is one registry entry,
  // and a second push registering over the first would hand its answer to the wrong boot.
  const onLanded = (outcome: Extract<UpgradeOutcome, { status: "ok" }>) =>
    deps.channels.broadcast(
      "user:",
      { type: "web_updated", rev: outcome.web.rev },
      "server_event",
    );

  const upgrade = async (c: Context<AppEnv>): Promise<Response> => {
    if (mediaType(c.req.header("content-type"))?.essence !== "application/json") {
      return deps.control.endpoint(c.req.raw, onLanded);
    }

    const body = await readJson(c);
    const selection = requireString(body, "selection");
    if (Object.keys(body).length !== 1) throw badRequest("expected { selection: <32-hex id> }");

    const resident = deps.resources.claim<ResidentHostSnapshot>(RESIDENT_HOST_RESOURCE_ID) ?? null;

    let outcome: UpgradeOutcome;
    try {
      // Validate and pre-warm before entering the host queue.
      const { root } = deps.config;
      const { manifest, baseImage } = await consumePreparedSelection(root, selection, resident);
      if (manifest.assets) {
        const dir = path.join(root, "hmr", manifest.assets.dir);
        if (dir !== deps.assetsDir?.()) unpackedAssetsDir(dir);
      }
      outcome = await deps.control.upgrade(async (live) => {
        // The ticket's base was read from disk. It says nothing about what is running.
        const active = await inspectCarriedSelection(root);
        if (active.kind === "broken") throw new Error(active.reason);
        const disk = active.kind === "existing" ? active.manifest : null;
        const base = resident && residentCarriedImageOf(disk, resident);
        const running = resident && residentCarriedImageOf(live, resident);
        if ((disk && !base) || (live && !running)) {
          throw new Error("cannot hot-activate over a non-resident version");
        }
        const committed = sameStoreSelection(disk, manifest);
        if (!committed && base !== baseImage) {
          throw new Error("stale prepared selection: Home changed since preparation; retry update");
        }
        return !sameStoreSelection(live, manifest) || !committed ? manifest : null;
      });
    } catch (err) {
      // A refused boot may have recorded a plugin conflict for answerPush.
      return handleError(badRequest(err instanceof Error ? err.message : String(err)), c);
    }
    if (outcome.status === "ok" && outcome.mode !== "unchanged") onLanded(outcome);
    return c.json(outcome);
  };

  // Requests can outlive their router. Keep the queue with the host's slip.
  const pushQueue = "platform.pushQueue";
  routes.post("/upgrade", (c) => {
    const previous = deps.resources.claim<Promise<unknown>>(pushQueue) ?? Promise.resolve();
    const push = previous.then(async () => {
      const { slip, close } = openPushSlip(deps.resources, acceptsLeavingOut(c.req.raw));
      try {
        return await answerPush(slip, await upgrade(c));
      } finally {
        close();
      }
    });
    const release = deps.resources.register(pushQueue, push.catch(() => undefined));
    return push.finally(release);
  });

  return routes;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      // Manifest data is literal (gen-ifaces reads it off the source): the same prefix packages/hmr exports as HMR_ROUTE_PREFIX.
      // `auth: "none"` only in the manifest: the group gates itself, network first, then the
      // platform's own auth middleware — the order the gate's tests pin.
      { id: "HmrRoutes.routes", prefix: "/api/hmr", auth: "none", order: 5 },
    ],
  },
})
export class HmrRoutes {
  @Use() private readonly control!: HmrControl;
  @Use() private readonly auth!: Auth;
  @Use() private readonly config!: Config;
  @Use() private readonly channels!: Channels;
  @Use() private readonly hmr!: Hmr;
  @Bind("HmrRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = hmrRoutes({
      // The node's contract keeps the instance and the outcome opaque; the routes speak the real types.
      control: this.control as unknown as HmrControlApi,
      auth: this.auth,
      config: this.config,
      channels: this.channels,
      resources: this.hmr.resources,
      assetsDir: () => this.hmr.assetsDir(),
    });
  }
}
