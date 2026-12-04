/**
 * User-level server event stream: GET /api/events (SSE user channel).
 * Carries cross-Session notifications (reserved for automated tasks); sends a `hello` handshake event on connect.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { sseEndpoint, streamRevocation } from "../../../../packages/server/src/http/sse.js";
import type { ChannelHub } from "../../../../packages/server/src/runtime/channel.js";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Channels } from "../../../../packages/server/src/hmr/capabilities.js";
import { LiveStreams } from "@prismshadow/penguin-library-auth/live-streams";
import { Auth } from "@prismshadow/penguin-library-auth";
import { userChannelKey } from "../../../../packages/server/src/http/user-channel.js";

/** What this route group reaches — bound by its module (src/modules). */
export interface EventsRouteDeps {
  channels: ChannelHub;
  /** The registry that ends this stream when the session behind it is revoked. */
  liveStreams: LiveStreams;
  /** Re-validates the session behind an open stream, once per heartbeat. */
  auth: Auth;
}

// The user channel's key lives in its own module (the plugin face exports it); re-exported for
// the services and routes that name it beside the stream.
export { userChannelKey };

export function eventsRoutes(deps: EventsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    const channel = deps.channels.get(userChannelKey(c.var.user.userId));
    return sseEndpoint(c, channel, {
      initialEvents: [{ type: "hello" }],
      revocation: streamRevocation(c, c.var.user, deps),
      // The stream beats as well as pings: a machine's events reach the hub over this
      // endpoint, and both the hub and the browser end a stream that misses two beats
      // (machines/event-hub.ts, web api/socket.ts). A comment line is invisible to both.
      heartbeatEvent: true,
    });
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
  @Use() private readonly channels!: Channels;
  @Use() private readonly liveStreams!: LiveStreams;
  @Use() private readonly auth!: Auth;
  @Bind("EventsRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = eventsRoutes({
      channels: this.channels as ChannelHub,
      liveStreams: this.liveStreams,
      auth: this.auth,
    });
  }
}
