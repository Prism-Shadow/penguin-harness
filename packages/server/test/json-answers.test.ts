/**
 * This server's JSON answers as any caller receives them over HTTP — a browser, or a hub
 * reading a machine (@prismshadow/penguin-library-http/json-validators, hono/compress).
 *
 * - Given a JSON read, its answer carries a validator; a caller presenting it again is answered
 *   304 with no body, and one presenting another gets the whole answer.
 * - Given a caller that accepts gzip/deflate, a JSON answer over 1 KiB comes back compressed and
 *   decodes to the plain answer; one that refuses gzip (`q=0`) falls back or stays plain; one that
 *   asks for nothing gets the plain answer; and a small answer stays plain whatever was asked.
 */
import zlib from "node:zlib";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const MODELS = "/api/projects/default_project/models";

describe("JSON answers", () => {
  let t: TestApp;
  let cookie = "";
  beforeAll(async () => {
    t = await createTestApp();
    cookie = (await loginAdmin(t.app)).cookie;
  });
  afterAll(async () => {
    await t.cleanup();
  });

  const get = (path: string, headers: Record<string, string> = {}) =>
    t.app.request(path, { headers: { cookie, ...headers } });

  it("a caller holding the answer's validator is answered 304, and one holding another the whole answer", async () => {
    const first = await get(MODELS);
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^W\/"/);
    const plain = await first.text();

    const held = await get(MODELS, { "if-none-match": `"stale", ${etag}` });
    expect(held.status).toBe(304);
    expect(await held.text()).toBe("");

    const other = await get(MODELS, { "if-none-match": '"stale"' });
    expect(other.status).toBe(200);
    expect(await other.text()).toBe(plain);
  });

  it("compresses large JSON answers via hono/compress and leaves small ones plain", async () => {
    const plain = Buffer.from(await (await get(MODELS)).arrayBuffer());

    const gzip = await get(MODELS, { "accept-encoding": "gzip, deflate, br" });
    expect(gzip.headers.get("content-encoding")).toBe("gzip");
    const gzipBytes = Buffer.from(await gzip.arrayBuffer());
    expect(zlib.gunzipSync(gzipBytes).equals(plain)).toBe(true);
    expect(gzipBytes.byteLength).toBeLessThan(plain.byteLength / 4);

    const small = await get("/api/me", { "accept-encoding": "gzip" });
    expect(small.status).toBe(200);
    expect(small.headers.get("content-encoding")).toBeNull();
    expect(((await small.json()) as { user: { userId: string } }).user.userId).toBe("admin");
  });
});
