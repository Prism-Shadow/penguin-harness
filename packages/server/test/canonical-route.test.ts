/**
 * The canonical scope-resource route seam (PRFC-0030): one mounting shape beside a module's
 * own legacy prefixes. The legacy prefix keeps answering unchanged; the canonical shape
 * reaches the same resource; the handler reads which scope and resource the request names
 * off the URL; and only the methods the spec mounts answer at all.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  CANONICAL_RESOURCE_ROOT,
  canonicalResourcePath,
  mountCanonicalResourceRoute,
} from "../src/http/canonical-route.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

function app(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  // The module's own legacy prefix, served as it always was.
  app.get("/api/sessions/:id", (c) => c.json({ legacy: c.req.param("id") }));
  // The same resource under the canonical shape.
  mountCanonicalResourceRoute(
    app,
    { scope: "project", resource: "session", codec: "typed", path: "/:id" },
    {
      get: (c, target) => c.json({ scope: target.scope, res: target.res, id: c.req.param("id") }),
      delete: (c, target) => c.json({ deleted: target.res === "session" }),
    },
  );
  return app;
}

describe("the canonical scope-resource route seam", () => {
  it("answers a canonical request beside the module's own legacy prefix", async () => {
    const a = app();
    const legacy = await a.request("http://localhost/api/sessions/s1");
    expect(legacy.status).toBe(200);
    expect(await legacy.json()).toEqual({ legacy: "s1" });

    const canonical = await a.request("http://localhost/api/scope/p1/res/session/s2");
    expect(canonical.status).toBe(200);
    expect(await canonical.json()).toEqual({ scope: "p1", res: "session", id: "s2" });
  });

  it("answers only the methods the spec mounts", async () => {
    const a = app();
    const deleted = await a.request("http://localhost/api/scope/p1/res/session/s2", {
      method: "DELETE",
    });
    expect(deleted.status).toBe(200);
    expect(await deleted.json()).toEqual({ deleted: true });

    const unmounted = await a.request("http://localhost/api/scope/p1/res/session/s2", {
      method: "POST",
    });
    expect(unmounted.status).toBe(404);
  });

  it("names the canonical root and the spec's path", () => {
    expect(CANONICAL_RESOURCE_ROOT).toBe("/api/scope/:scope/res/:res");
    expect(canonicalResourcePath({ scope: "project", resource: "session", codec: "raw" })).toBe(
      "/api/scope/:scope/res/:res",
    );
    expect(
      canonicalResourcePath({ scope: "project", resource: "session", codec: "raw", path: "/:id" }),
    ).toBe("/api/scope/:scope/res/:res/:id");
  });
});
