/**
 * This server's JSON answers as any caller receives them over HTTP — a browser, or a hub
 * reading a machine (@prismshadow/penguin-library-http/json-validators, @prismshadow/penguin-library-http/json-compression).
 *
 * Mounted standalone: the two middlewares applied to /api/* in the HttpModule's own order
 * (json-compression first, json-validators second), over one large synthetic JSON route (the
 * path kept, its answer a synthetic payload of the same kind) and one small one. The real
 * routes' assembly — these middlewares beside the auth gates and every domain route — is
 * covered by the server suite's http-route-groups.test.ts. Migrated from
 * packages/server/test/json-answers.test.ts unchanged in its assertions.
 *
 * - Given a JSON read, its answer carries a validator; a caller presenting it again is answered
 *   304 with no body, and one presenting another gets the whole answer.
 * - Given a caller that accepts brotli, a JSON answer over 1 KiB comes back in brotli and decodes
 *   to the plain answer; one that refuses brotli (`q=0`) gets gzip; one that asks for nothing
 *   gets the plain answer; and a small answer stays plain whatever was asked.
 */
import zlib from "node:zlib";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import { handleError } from "../src/errors.js";
import { jsonCompression } from "../src/json-compression.js";
import { jsonValidators } from "../src/json-validators.js";

const MODELS = "/api/projects/default_project/models";

/** A models-shaped synthetic answer: well over the 1 KiB the compressor starts at. */
const MODELS_PAYLOAD = {
  defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
  models: Array.from({ length: 40 }, (_, i) => ({
    provider: i % 2 === 0 ? "anthropic" : "openai",
    modelId: `model-${String(i).padStart(3, "0")}`,
    displayName: `Model ${i}`,
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    capabilities: { tools: true, vision: i % 4 === 0, thinking: i % 3 === 0 },
  })),
};

describe("JSON answers", () => {
  let app: Hono;
  beforeAll(() => {
    app = new Hono();
    app.onError(handleError);
    // The HttpModule's own pair and order (src/http/app.ts): compression, then validators.
    app.use("/api/*", jsonCompression());
    app.use("/api/*", jsonValidators());
    app.get(MODELS, (c) => c.json(MODELS_PAYLOAD));
    app.get("/api/me", (c) => c.json({ user: { userId: "admin" } }));
  });

  const get = (path: string, headers: Record<string, string> = {}) =>
    app.request(path, { headers });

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

  it("is compressed in the best encoding the caller accepts, and only when worth it", async () => {
    const plain = Buffer.from(await (await get(MODELS)).arrayBuffer());

    const br = await get(MODELS, { "accept-encoding": "gzip, deflate, br" });
    expect(br.headers.get("content-encoding")).toBe("br");
    const brBytes = Buffer.from(await br.arrayBuffer());
    expect(zlib.brotliDecompressSync(brBytes).equals(plain)).toBe(true);
    expect(brBytes.byteLength).toBeLessThan(plain.byteLength / 4);

    const gzip = await get(MODELS, { "accept-encoding": "br;q=0, gzip" });
    expect(gzip.headers.get("content-encoding")).toBe("gzip");
    expect(zlib.gunzipSync(Buffer.from(await gzip.arrayBuffer())).equals(plain)).toBe(true);

    const none = await get(MODELS);
    expect(none.headers.get("content-encoding")).toBeNull();

    const small = await get("/api/me", { "accept-encoding": "br" });
    expect(small.status).toBe(200);
    expect(small.headers.get("content-encoding")).toBeNull();
    expect(((await small.json()) as { user: { userId: string } }).user.userId).toBe("admin");
  });
});
