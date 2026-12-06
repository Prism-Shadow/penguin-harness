/**
 * Auth routes: POST /api/auth/login | logout, GET /api/auth/claim.
 *
 * The group moved to the auth domain library
 * (@prismshadow/penguin-library-auth/auth-routes, services+routes restack S14) — it speaks
 * the library's vocabulary and structural ports. This file keeps the @Component that binds
 * the group into the platform tree (it reaches the HMR layer's `Config` and `Desktop`
 * capability handles, which a library cannot name), and re-exports the moved shapes for the
 * server's own import paths.
 */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Auth } from "@prismshadow/penguin-library-auth";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import { Config, Desktop } from "../../hmr/capabilities.js";
import { authRoutes } from "@prismshadow/penguin-library-auth/auth-routes";

export {
  authRoutes,
  type AuthResponse,
  type AuthRouteDeps,
} from "@prismshadow/penguin-library-auth/auth-routes";

/**
 * Platform code: who may sign in and how is policy. The HMR layer mounts a copy of these
 * routes below its seam for a platform older than this move, which declines the prefix.
 */
@Component({
  contributes: {
    "HttpModule.routes": [{ id: "AuthRoutes.routes", prefix: "/api/auth", auth: "none", order: 5 }],
  },
})
export class AuthRoutes {
  @Use() private readonly auth!: Auth;
  @Use() private readonly config!: Config;
  @Use() private readonly desktop!: Desktop;
  @Bind("AuthRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    this.routes = authRoutes({
      authService: this.auth,
      config: this.config,
      desktop: this.desktop.current(),
    });
  }
}
