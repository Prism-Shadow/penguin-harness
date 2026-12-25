/**
 * Install-identity route: `GET /api/install -> { installId }`.
 *
 * PUBLIC (no login required), and that is a requirement rather than a convenience: the web
 * app compares this id against the one in `localStorage` before React mounts, which is
 * before it knows whether anyone is signed in — and the case this whole mechanism exists
 * for, a wiped data root, is precisely the case where nobody is. See install-id.ts for why
 * publishing the id discloses nothing.
 *
 * Mounted in the PLATFORM, above its auth gate (the server's http/app.ts HttpModule). A hot
 * push carries platform + cli + web dist as one version and never the runtime, so putting
 * the route where the platform is puts it where the web bundle that calls it is: the two can
 * never arrive on an installation separately. The data root is still the runtime's —
 * `deps.config.root` comes from the claimed capabilities either way — so ownership of the
 * FILE and ownership of the route are simply different questions.
 *
 * The id is read per request rather than captured at boot. It is one small file and the
 * request happens once per page load, and reading it live is what makes the answer follow
 * the root: a root deleted out from under a running server reports a NEW id on the next
 * load instead of a remembered one, so the browser sweeps without waiting for a restart.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import { ensureInstallId } from "./install-id.js";

/** What this route group reaches — bound by its module (the server's src/modules). */
export interface InstallRouteDeps {
  config: Pick<Config, "root">;
}

/**
 * GET /api/install — the identity of the data root this server is serving (install-id.ts),
 * read by the web app before it mounts so state persisted against a DIFFERENT root can be
 * swept. Public, like the login route it sits next to. (Mirrors the server's api/types.ts,
 * whose copy stays until the API vocabulary consolidates into the domain packages.)
 */
export interface InstallResponse {
  /**
   * Opaque per-data-root id, or null when the server could not establish one (an
   * unreadable or unwritable root). Null means "unknown", and a client must change
   * nothing on it — never treat it as a new install.
   */
  installId: string | null;
}

import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";

export function installRoutes(deps: InstallRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    return c.json({ installId: ensureInstallId(deps.config.root) } satisfies InstallResponse);
  });

  return app;
}

/**
 * The data root's install identity, public (auth: none): the web app compares it against
 * localStorage before React mounts, before anyone is signed in. Mounted in the PLATFORM
 * because a push carries platform + web dist together, so the route and its caller move as one.
 */
@Component({
  key: "@prismshadow/penguin-server#InstallRoutes",
  contributes: {
    "HttpModule.routes": [
      {
        id: "InstallRoutes.routes",
        prefix: "/api/install",
        auth: "none",
        order: 5,
      },
    ],
  },
})
export class InstallRoutes {
  @Use() private readonly config!: Config;
  @Bind("InstallRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = installRoutes({ config: this.config });
  }
}
