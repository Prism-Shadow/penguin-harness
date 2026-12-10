/**
 * Theme packs (PRFC-0026 「路由」), per server: the route group moved to the setting domain
 * library (@prismshadow/penguin-library-setting/themes-routes, services+routes restack S14).
 * This file keeps the @Component that binds the group's server capabilities — the data root,
 * the web files the pushed platform serves, the clock and the channel hub the "changed"
 * announcement rides — and re-exports the moved shapes for the server's own import paths.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Channels, Clock, Config, Hmr, Paths } from "../../hmr/capabilities.js";
import { PACK_RULES, packRuleHits } from "@prismshadow/penguin-ui/pack-rules";
import { ThemeStore } from "@prismshadow/penguin-library-setting/theme-store";
import { themeRoutes } from "@prismshadow/penguin-library-setting/themes-routes";
import type { ServerEvent } from "@prismshadow/penguin-library-project";

export {
  THEME_FILE_HEADERS,
  themeRoutes,
  type ThemeRouteDeps,
} from "@prismshadow/penguin-library-setting/themes-routes";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "ThemeRoutes.routes",
        prefix: "/api/themes",
        auth: "user",
        order: 10,
      },
    ],
  },
})
export class ThemeRoutes {
  @Use() private readonly paths!: Paths;
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly channels!: Channels;
  @Use() private readonly clock!: Clock;
  @Bind("ThemeRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    const store = new ThemeStore({
      root: this.paths.root,
      webFiles: () => this.hmr.resolveWebSource() ?? { kind: "dir", dir: this.config.webDist },
      now: () => this.clock.now(),
      // The UI package's own table, the one its de-slop suite runs over the built-in packs: an
      // import is held to it with no hit allowed.
      cleanliness: { hits: packRuleHits, says: PACK_RULES },
    });
    const changed: ServerEvent = { type: "themes_changed" };
    this.routes = themeRoutes({
      store,
      announce: () => this.channels.broadcast("user:", changed, "server_event"),
    });
  }
}
