/**
 * The canonical scope-resource route seam (PRFC-0030): one mounting shape beside a module's
 * own legacy prefixes. The legacy prefix keeps answering unchanged; the canonical shape
 * reaches the same resource; the handler reads which scope and resource the request names
 * off the URL; and only the methods the spec mounts answer at all.
 *
 * The resource name is part of the route, literally: two groups registering different
 * resources under the same method and sub-path are two distinct routes that coexist —
 * neither shadows the other, whatever order they mount in — and a name nothing registered
 * reaches nothing. Every mounted spec's descriptor (scope, resource, codec, sub-path) is
 * readable off the app.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import {
  CANONICAL_RESOURCE_ROOT,
  canonicalResourcePath,
  canonicalResourcesOf,
  mountCanonicalResourceRoute,
} from "../src/http/canonical-route.js";
import type {
  CanonicalResourceHandler,
  CanonicalResourceSpec,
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

  it("names the canonical root, the resource's own segment, and the spec's path", () => {
    expect(CANONICAL_RESOURCE_ROOT).toBe("/api/scope/:scope/res");
    expect(canonicalResourcePath({ scope: "project", resource: "session", codec: "raw" })).toBe(
      "/api/scope/:scope/res/session",
    );
    expect(
      canonicalResourcePath({ scope: "project", resource: "session", codec: "raw", path: "/:id" }),
    ).toBe("/api/scope/:scope/res/session/:id");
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

  it("two groups registering different resources under one method and sub-path coexist", async () => {
    // The groups are mounted separately, the way the assembled core mounts every group
    // (http/app.ts): whatever one registered must stay reachable beside the other's, in
    // both mount orders — a literal resource segment cannot shadow a sibling group.
    const groupOf = (resource: string) => {
      const g = new Hono<AppEnv>();
      mountCanonicalResourceRoute(
        g,
        { scope: "project", resource, codec: "raw", path: "/:id" },
        { get: (c) => c.json({ served: resource, id: c.req.param("id") }) },
      );
      return g;
    };
    const session = groupOf("session");
    const file = groupOf("file");

    const first = new Hono<AppEnv>();
    first.onError(handleError);
    first.route("/", session);
    first.route("/", file);
    const second = new Hono<AppEnv>();
    second.onError(handleError);
    second.route("/", file);
    second.route("/", session);

    for (const mounted of [first, second]) {
      const s = await mounted.request("http://localhost/api/scope/p1/res/session/s2");
      expect(s.status).toBe(200);
      expect(await s.json()).toEqual({ served: "session", id: "s2" });
      const f = await mounted.request("http://localhost/api/scope/p1/res/file/f1");
      expect(f.status).toBe(200);
      expect(await f.json()).toEqual({ served: "file", id: "f1" });
    }
  });

  it("reaches nothing for a resource name nothing registered", async () => {
    const a = new Hono<AppEnv>();
    a.onError(handleError);
    mountCanonicalResourceRoute(
      a,
      { scope: "project", resource: "session", codec: "typed", path: "/:id" },
      { get: (c) => c.json({ served: "session", id: c.req.param("id") }) },
    );

    const unknown = await a.request("http://localhost/api/scope/p1/res/elsewhere/s2");
    expect(unknown.status).toBe(404);
    // The mounted resource itself is unaffected by the path beside it.
    const known = await a.request("http://localhost/api/scope/p1/res/session/s2");
    expect(known.status).toBe(200);
  });

  it("serves the resource root and its sub-path as the separate routes they are", async () => {
    const a = new Hono<AppEnv>();
    a.onError(handleError);
    let calls = 0;
    const counting =
      (label: string): CanonicalResourceHandler =>
      (c) =>
        c.json({ calls: (calls += 1), label });
    const mount = (spec: CanonicalResourceSpec, label: string) =>
      mountCanonicalResourceRoute(a, spec, { get: counting(label) });
    mount({ scope: "project", resource: "session", codec: "typed" }, "root");
    mount({ scope: "project", resource: "session", codec: "typed", path: "/:id" }, "sub");
    // A different resource's root is its own route beside the session one's. Every mount
    // happens before the first request, the way the assembled surface registers at boot —
    // Hono freezes a router's matcher once a request has been served.
    mount({ scope: "project", resource: "file", codec: "raw" }, "file-root");
    expect(await (await a.request("http://localhost/api/scope/p1/res/session")).json()).toEqual({
      calls: 1,
      label: "root",
    });
    expect(await (await a.request("http://localhost/api/scope/p1/res/session/s1")).json()).toEqual({
      calls: 2,
      label: "sub",
    });
    expect(await (await a.request("http://localhost/api/scope/p1/res/file")).json()).toEqual({
      calls: 3,
      label: "file-root",
    });
    expect(await (await a.request("http://localhost/api/scope/p1/res/session")).json()).toEqual({
      calls: 4,
      label: "root",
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
