/**
 * The runtime handshake's route moved to the machines domain package
 * (@prismshadow/penguin-library-machine/handshake-route) with the server's version report
 * handed in as a port; this file keeps the component that binds that port to the platform's
 * capabilities, and re-exports the moved shapes so the server's own import paths keep working.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { Hmr, Paths } from "../../hmr/capabilities.js";
import { versionReport } from "../../version-report.js";
import {
  bootIdentity,
  handshakeRoutes,
} from "@prismshadow/penguin-library-machine/handshake-route";

export {
  bootIdentity,
  handshakeRoutes,
} from "@prismshadow/penguin-library-machine/handshake-route";

/**
 * The route group as a module component: mounted by the platform's ApiModule beside the version
 * routes it shares a door with (`src/platform.ts`), at `/api/handshake`.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "HandshakeRoutes.routes", prefix: "/api/handshake", auth: "user", order: 21 },
    ],
  },
})
export class HandshakeRoutes {
  @Use() private readonly paths!: Paths;
  @Use() private readonly hmr!: Hmr;
  @Bind("HandshakeRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    const identity = bootIdentity(this.hmr.resources, this.paths.root, (root) =>
      versionReport(root, this.hmr),
    );
    this.routes = handshakeRoutes({ identity: () => identity });
  }
}
