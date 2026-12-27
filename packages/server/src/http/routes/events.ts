/**
 * User-level server event stream: GET /api/events.
 *
 * Stateless per-connection stream carrying:
 *   - Project-scoped Session list projections (`ProjectEvents.subscribeUser`)
 *   - Server-internal host refresh signals (`HostNotifier`: `web_updated`, `contributions_changed`)
 *   - Stream control events (`hello`, `resync_required` on reconnect with `Last-Event-ID`, `heartbeat`)
 *
 * Uses `liveEventStream` directly (HTTP SSE + API WebSocket) with no shared ring buffer or
 * generic `ChannelHub`: a client reconnecting with a `Last-Event-ID` receives `resync_required`
 * and re-reads its authoritative snapshots from the REST endpoints.
 */
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { liveEventStream } from "@prismshadow/penguin-library-http/event-stream";
import { streamRevocation } from "../sse.js";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { HostNotifier } from "../../hmr/capabilities.js";
import type { LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { ProjectEvents } from "@prismshadow/penguin-library-project";

/** What this route group reaches — bound by its module (src/modules). */
export interface EventsRouteDeps {
  projectEvents: ProjectEvents;
  hostEvents: HostNotifier;
  /** The registry that ends this stream when the session behind it is revoked. */
  liveStreams: LiveStreams;
  /** Re-validates the session behind an open stream, once per heartbeat. */
  auth: Auth;
}

export function eventsRoutes(deps: EventsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    const userId = c.var.user.userId;
    const rawLastEventId = c.req.header("Last-Event-ID") ?? c.req.query("lastEventId");
    const lastEventId =
      rawLastEventId !== undefined && rawLastEventId.trim() !== "" ? rawLastEventId : undefined;
    const epoch = randomUUID().slice(0, 8);
    let seq = 1;
    return liveEventStream(
      c,
      (send) => {
        const offProject = deps.projectEvents.subscribeUser(userId, send);
        const offHost = deps.hostEvents.subscribe(send);
        return () => {
          offHost();
          offProject();
        };
      },
      {
        initialEvents:
          lastEventId !== undefined
            ? [{ type: "resync_required" }, { type: "hello" }]
            : [{ type: "hello" }],
        // The stream beats as well as pings: a machine's events reach the hub over this
        // endpoint, and both the hub and the browser end a stream that misses two beats
        // (machines/event-hub.ts, web api/socket.ts).
        heartbeatEvent: true,
        revocation: streamRevocation(c, c.var.user, deps),
        nextId: () => `${epoch}-${seq++}`,
      },
    );
  });

  return app;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "EventsRoutes.routes",
        prefix: "/api/events",
        auth: "user",
        order: 60,
      },
    ],
  },
})
export class EventsRoutes {
  @Use() private readonly projectEvents!: ProjectEvents;
  @Use() private readonly hostEvents!: HostNotifier;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly auth!: Auth;
  @Bind("EventsRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = eventsRoutes({
      projectEvents: this.projectEvents,
      hostEvents: this.hostEvents,
      liveStreams: this.liveStreams,
      auth: this.auth,
    });
  }
}
