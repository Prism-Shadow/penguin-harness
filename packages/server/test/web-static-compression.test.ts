/**
 * Verifies the static frontend routes in `app.ts` are wired through `hono/compress`.
 */
import zlib from "node:zlib";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestApp, makeTempRoot } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const BIG_JS = `console.log("${"x".repeat(4000)}");\n`;

describe("static compression", () => {
  let t: TestApp;
  let webDist: string;

  beforeEach(async () => {
    webDist = path.join(await makeTempRoot(), "web");
    await fs.mkdir(path.join(webDist, "assets"), { recursive: true });
    await fs.writeFile(path.join(webDist, "index.html"), `<html>${"y".repeat(4000)}</html>`);
    await fs.writeFile(path.join(webDist, "assets", "index-abc123.js"), BIG_JS);
    t = await createTestApp({ config: { webDist } });
  });
  afterEach(async () => {
    await t.cleanup();
  });

  it("compresses static JS via hono/compress and preserves 304 revalidation", async () => {
    const res = await t.app.request("/assets/index-abc123.js", {
      headers: { "accept-encoding": "gzip" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBe("gzip");
    expect(res.headers.get("vary")).toBe("Accept-Encoding");
    expect(zlib.gunzipSync(Buffer.from(await res.arrayBuffer())).toString()).toBe(BIG_JS);

    const html = await t.app.request("/index.html", { headers: { "accept-encoding": "gzip" } });
    const revalidated = await t.app.request("/index.html", {
      headers: { "accept-encoding": "gzip", "if-none-match": html.headers.get("etag")! },
    });
    expect(revalidated.status).toBe(304);
    expect(revalidated.headers.get("etag")).toBe(html.headers.get("etag"));
    expect(revalidated.headers.get("vary")).toBe("Accept-Encoding");
  });
});
