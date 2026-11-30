/**
 * The RSI API's public routes, `/api/rsi/v1`, mounted in front of the cookie gate: an adapter
 * on a source machine has no cookie, only the ingest token it was given.
 *
 *   POST /traces/push   ingest token   one Session revision (snapshot or delta), merged and stored
 *   *    anything else  404            JSON `RsiErrorEnvelope`, never the SPA
 *
 * The other ten methods of the protocol are the adapter's to serve; this server answers only
 * the receiver's. Every failure leaves as an `RsiErrorEnvelope` (the group's own `onError`),
 * since the platform's `{ error: { code, message } }` has no `phase`, `retryable` or
 * `repair_hint`. No CORS header is set here or by the global guards, and no cookie is read.
 */
import { Hono } from "hono";
import { RsiError } from "@prismshadow/rsi-protocol";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { RsiStore } from "@prismshadow/penguin-library-rsi";
import { HttpError, isHttpError } from "../http/errors.js";
import { mediaType } from "@prismshadow/penguin-library-http/media-type";
import { requireRsiAuth } from "./gate.js";
import type { RsiEnv } from "./gate.js";
import { rsiErrorResponse } from "./http-edge.js";
import type { RsiIngest } from "./ingest.js";
import type { AppEnv } from "../auth/middleware.js";

export interface RsiPublicDeps {
  store: Pick<RsiStore, "findTokenByHash" | "getSource" | "touchToken">;
  ingest: Pick<RsiIngest, "ingestPush">;
  errors: Pick<Errors, "record">;
  now: () => Date;
}

export function rsiPublicRoutes(deps: RsiPublicDeps): Hono<AppEnv> {
  const app = new Hono<RsiEnv>();

  // The group's own handler: a sub-app that sets one answers its errors itself, so nothing
  // here reaches the platform's `handleError`.
  app.onError((err, c) => {
    if (!(err instanceof RsiError) && !isHttpError(err)) {
      deps.errors.record({ source: "http", err });
    }
    return rsiErrorResponse(err, c);
  });

  app.post(
    "/traces/push",
    requireRsiAuth(deps, { role: "ingest", phase: "push_traces" }),
    async (c) => {
      if (mediaType(c.req.header("content-type"))?.essence !== "application/json") {
        throw new HttpError(415, "unsupported_media_type", "The body must be application/json.");
      }
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        throw new RsiError("invalid_request", "The request body must be valid JSON.", {
          phase: "push_traces",
        });
      }
      return c.json(await deps.ingest.ingestPush(c.var.rsiAuth.source, body));
    },
  );

  app.all("*", (c) => {
    throw new HttpError(404, "not_found", `No RSI endpoint ${c.req.method} ${c.req.path}.`);
  });

  return app as unknown as Hono<AppEnv>;
}
