/**
 * The plugin market's routes moved to the plugin library package
 * (@prismshadow/penguin-library-plugin/routes/plugin-market): the factory takes its document
 * source and picture cache as parameters. This file keeps the
 * component that binds those to the platform's config and log — and the
 * parked document, which rides a hot push the way the plugin index's does — and re-exports
 * the moved factory so the server's own import paths keep working.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx, Json } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Clock, Config, Log } from "../../hmr/capabilities.js";
import {
  marketSource,
  parseMarketDocument,
  resolvePluginMarketUrl,
} from "@prismshadow/penguin-library-plugin/market";
import type { MarketSnapshot, MarketSource } from "@prismshadow/penguin-library-plugin/market";
import {
  marketPictureDir,
  marketPictures,
} from "@prismshadow/penguin-library-plugin/market-pictures";
import { indexMirrorRules } from "@prismshadow/penguin-library-plugin/mirror-settings";
import { pluginMarketRoutes } from "@prismshadow/penguin-library-plugin/routes/plugin-market";

export { pluginMarketRoutes } from "@prismshadow/penguin-library-plugin/routes/plugin-market";

/** A parked document read again: the parser decides what a previous App left, as for any source. */
function reseed(parked: unknown): MarketSnapshot | null {
  if (typeof parked !== "object" || parked === null) return null;
  const { at, document } = parked as { at?: unknown; document?: unknown };
  if (typeof at !== "number") return null;
  try {
    return { at, document: parseMarketDocument(document, "a previous App") };
  } catch {
    return null;
  }
}

/**
 * The market's routes, deployment-global like the plugin index. The published document rides a
 * hot push the way the index does: the successor starts from what the last App fetched, so a
 * refresh that fails right after the push still answers with it.
 */
@Component({
  contributes: {
    "HttpModule.routes": [
      { id: "PluginMarketRoutes.routes", prefix: "/api/plugins/market", auth: "user", order: 68 },
    ],
  },
  context: {
    version: 1,
    schema: { "market?": { at: "number", document: "unknown" } },
  },
})
export class PluginMarketRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly log!: Log;
  @Use() private readonly clock!: Clock;
  @Bind("PluginMarketRoutes.routes") routes!: Hono<AppEnv>;
  private source: MarketSource | null = null;

  setup(_ctx: ClassCtx, context: Json) {
    // A runtime older than PENGUIN_PLUGIN_MARKET publishes no `pluginMarketUrl`: the variable is
    // then read from this process's own environment, so `off` holds on that runtime too.
    const url =
      this.config.pluginMarketUrl !== undefined
        ? this.config.pluginMarketUrl
        : resolvePluginMarketUrl(process.env.PENGUIN_PLUGIN_MARKET);
    // The mirrors the plugin index fetches try after a source's own URL (the plugin market's sources).
    const proxy = () => indexMirrorRules();
    const log = (line: string) => this.log.info(line);
    this.source = marketSource({
      url,
      proxy,
      clock: this.clock,
      seed: reseed((context as { market?: unknown } | null)?.market),
      onFailure: (message) => log(`[plugin-market] ${message}`),
    });
    this.routes = pluginMarketRoutes({
      source: this.source,
      pictures: marketPictures({
        dir: marketPictureDir(this.config.root),
        proxy,
        clock: this.clock,
        log,
      }),
    });
  }

  park(): Json {
    const market = this.source?.snapshot() ?? null;
    return market === null ? null : ({ market } as unknown as Json);
  }
}
