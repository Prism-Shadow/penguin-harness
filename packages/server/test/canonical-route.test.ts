/**
 * The canonical scope-resource route seam (PRFC-0030): one mounting shape beside a module's
 * own legacy prefixes. The legacy prefix keeps answering unchanged; the canonical shape
 * reaches the same resource; the handler reads which scope and resource the request names
 * off the URL; and only the methods the spec mounts answer at all.
 *
 * The resource name is part of the route: two specs sharing a method and sub-path each
 * serve their own resource and never each other's callers, a name nothing registered is a
 * 404, and every mounted spec's descriptor (scope, resource, codec, sub-path) is readable
 * off the app.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  CANONICAL_RESOURCE_ROOT,
  canonicalResourcePath,
  canonicalResourcesOf,
  mountCanonicalResourceRoute,
} from "../src/http/canonical-route.js";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { handleError } from "@prismshadow/penguin-library-http/errors";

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

  it("serves two resources that share a method and sub-path, each its own", async () => {
    const a = new Hono<AppEnv>();
    a.onError(handleError);
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { get: (c) => c.json({ served: "session", id: c.req.param("id") }) },
    );
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "file", codec: "raw", path: "/:id" },
      { get: (c) => c.json({ served: "file", id: c.req.param("id") }) },
    );

    const session = await a.request("http://localhost/api/scope/p1/res/session/s2");
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({ served: "session", id: "s2" });

    const file = await a.request("http://localhost/api/scope/p1/res/file/f1");
    expect(file.status).toBe(200);
    expect(await file.json()).toEqual({ served: "file", id: "f1" });

    // A later mount did not shadow the first: the session resource still answers.
    const sessionAgain = await a.request("http://localhost/api/scope/p1/res/session/s3");
    expect(sessionAgain.status).toBe(200);
    expect(await sessionAgain.json()).toEqual({ served: "session", id: "s3" });
  });

  it("answers 404 for a resource name nothing registered", async () => {
    const a = new Hono<AppEnv>();
    a.onError(handleError);
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { get: (c) => c.json({ served: "session", id: c.req.param("id") }) },
    );

    const unknown = await a.request("http://localhost/api/scope/p1/res/elsewhere/s2");
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "not_found" } });
    // The mounted resource itself is unaffected by the wildcard beside it.
    const known = await a.request("http://localhost/api/scope/p1/res/session/s2");
    expect(known.status).toBe(200);
  });

  it("keeps two mounts of the same resource from stacking handlers", async () => {
    const a = new Hono<AppEnv>();
    a.onError(handleError);
    let calls = 0;
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed" },
      { get: (c) => c.json({ calls: (calls += 1) }) },
    );
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { get: (c) => c.json({ calls: (calls += 1) }) },
    );
    // Different sub-paths are different mounts (the root and /:id), each serving once.
    expect(await (await a.request("http://localhost/api/scope/p1/res/session")).json()).toEqual({
      calls: 1,
    });
    expect(await (await a.request("http://localhost/api/scope/p1/res/session/s1")).json()).toEqual({
      calls: 2,
    });
    // A re-mount of the same method and sub-path extends the dispatch instead of adding a
    // second handler for the same route.
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "file", codec: "raw" },
      { get: (c) => c.json({ calls: (calls += 1) }) },
    );
    expect(await (await a.request("http://localhost/api/scope/p1/res/file")).json()).toEqual({
      calls: 3,
    });
    expect(await (await a.request("http://localhost/api/scope/p1/res/session")).json()).toEqual({
      calls: 4,
    });
  });

  it("reads the registered descriptors back, in mount order", async () => {
    const a = new Hono<AppEnv>();
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { get: (c) => c.json({}) },
    );
    mountCanonicalResourceRoute(
      a,
      { scope: "org", resource: "file", codec: "raw" },
      { get: (c) => c.json({}), post: (c) => c.json({}) },
    );

    expect(canonicalResourcesOf(a)).toEqual([
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { scope: "org", resource: "file", codec: "raw", path: "" },
      { scope: "org", resource: "file", codec: "raw", path: "" },
    ]);
    // An app that mounted nothing reads as empty.
    expect(canonicalResourcesOf(new Hono<AppEnv>())).toEqual([]);
  });
});
