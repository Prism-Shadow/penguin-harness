/**
 * Theme packs module (PRFC-0026): binds the theme store and HTTP routes over the host's
 * capabilities so `@prismshadow/penguin-library-setting`'s plugin provides `ThemesModule`.
 */
import { Hono } from "hono";
import { Bind, Component, Module, Use } from "@prismshadow/penguin-core/plugin";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import type {
  Channels,
  Config,
  Paths,
  WebSourceHmr,
} from "@prismshadow/penguin-library-http/host-ports";
import type { Clock } from "@prismshadow/penguin-library-sys";
import { PACK_RULES, packRuleHits } from "@prismshadow/penguin-ui/pack-rules";
import { ThemeStore } from "./theme-store.js";
import { themeRoutes } from "./themes-routes.js";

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
  @Use() private readonly hmr!: WebSourceHmr;
  @Use() private readonly channels!: Channels;
  @Use() private readonly clock!: Clock;
  @Bind("ThemeRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    const store = new ThemeStore({
      root: this.paths.root,
      webFiles: () => this.hmr.resolveWebSource() ?? { kind: "dir", dir: this.config.webDist },
      clock: this.clock,
      // The UI package's own table, the one its de-slop suite runs over the built-in packs: an
      // import is held to it with no hit allowed.
      cleanliness: { hits: packRuleHits, says: PACK_RULES },
    });
    this.routes = themeRoutes({
      store,
      announce: () => this.channels.broadcast("user:", { type: "themes_changed" }, "server_event"),
    });
  }
}

/**
 * The server's theme packs: the store under the data root and the routes over it. Its own group:
 * nothing else reads the store, and a pack is a per-server web resource, not a plugin.
 */
@Module({
  children: [ThemeRoutes],
  exports: [],
})
export class ThemesModule {}
