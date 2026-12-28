/**
 * The plugin market's curation, for the Web App's plugin market (any signed-in user):
 *   GET /api/plugins/market                        # PluginMarketResponse: hero, selected, art by package name, source
 *   GET /api/plugins/market/asset?path=…&rev=…     # one picture the current document names, as an image
 *
 * The document is the published one once it has answered, else the one embedded in this build
 * (plugin/market.ts). Every picture it names is served by this server, never by the page from
 * another host: from what the server fetched and kept (plugin/market-pictures.ts). The picture
 * route answers only a path the current document names — an icon, a screenshot, or a cover the
 * document still lists, which no page draws any more (every cover is drawn by the page itself
 * since 2026-12-08) — so it is not a proxy: any other path is 404 and nothing is fetched. A
 * picture that cannot be had is 404 too. `rev` is only the picture's cache key.
 *
 * The route group's own component (which binds the platform's config, log and hot-update
 * assets, and the parked document) stays with the server's assembly; the routes themselves are
 * this package's, built from a document source and a picture cache.
 */
import { Hono } from "hono";
import { ICON_CONTENT_TYPES } from "@prismshadow/penguin-core";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { marketPicturePaths, marketResponse } from "../market.js";
import type { MarketSource } from "../market.js";
import type { MarketPicture, MarketPictures } from "../market-pictures.js";
import { errorBody } from "@prismshadow/penguin-library-http/errors";

/** The headers a picture is answered with, beside its content type. */
const PICTURE_HEADERS: Readonly<Record<string, string>> = {
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cache-Control": "private, max-age=86400",
};

function pictureResponse(picture: MarketPicture): Response {
  return new Response(new Uint8Array(picture.bytes), {
    status: 200,
    headers: { "Content-Type": ICON_CONTENT_TYPES[picture.format], ...PICTURE_HEADERS },
  });
}

/** The two routes over a document source and a picture cache, both built by the caller. */
export function pluginMarketRoutes({
  source,
  pictures,
}: {
  source: MarketSource;
  pictures: MarketPictures;
}): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/", async (c) => c.json(marketResponse(await source.read())));
  // The refusals are answered here rather than thrown: an `<img>` asks for these, and a 404 is
  // the ordinary outcome the page draws its own fallback for, not an error to record.
  app.get("/asset", async (c) => {
    const path = c.req.query("path");
    if (path === undefined || path === "") {
      return c.json(errorBody("bad_request", "path is required"), 400);
    }
    const { document } = await source.read();
    if (!marketPicturePaths(document).has(path)) {
      return c.json(errorBody("not_found", "The plugin market names no such picture."), 404);
    }
    // Either document's paths sit beside the published one, of which the embedded is a copy. With
    // the published document off there is nowhere to fetch from, and nothing was ever kept.
    let url: string | null = null;
    if (source.url !== null) {
      try {
        url = new URL(path, source.url).href;
      } catch {
        url = null;
      }
    }
    const picture = url === null ? null : await pictures.get(url);
    if (picture === null) {
      return c.json(
        errorBody("market_picture_unavailable", "The picture could not be fetched."),
        404,
      );
    }
    return pictureResponse(picture);
  });
  return app;
}
