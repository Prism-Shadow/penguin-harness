/**
 * GET /extension/download: where the extension's zip is on the release mirror. The bucket is a
 * stand-in for the global fetch.
 *
 * - Given the newest mirrored release carries the zip, its address in that release is answered.
 * - Given a release mirrored before the zip was, an unreachable bucket, or a pointer that names
 *   another host, the answer is null.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { builtinBrowserRoutes } from "../../src/server/routes.js";
import type { BuiltinBrowser } from "../../src/server/service.js";

const BUCKET = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com";
const RELEASE = `${BUCKET}/releases/v1.2.3`;
const ZIP = `${RELEASE}/penguin-browser-extension.zip`;

/** The route's answer over a bucket holding `objects`; null for one that cannot be reached. */
async function ask(objects: Record<string, unknown> | null): Promise<unknown> {
  vi.stubGlobal("fetch", async (url: string) => {
    if (objects === null) throw new TypeError("fetch failed");
    return url in objects ? Response.json(objects[url]) : new Response(null, { status: 404 });
  });
  const app = new Hono();
  // The route asks nothing of the browser itself.
  app.route("/", builtinBrowserRoutes({} as BuiltinBrowser));
  const res = await app.request("/extension/download");
  expect(res.status).toBe(200);
  return res.json();
}

const pointer = (releaseBaseUrl: string) => ({
  [`${BUCKET}/latest.json`]: { schemaVersion: 1, tag: "v1.2.3", releaseBaseUrl },
});

afterEach(() => vi.unstubAllGlobals());

describe("the extension's zip on the release mirror", () => {
  it("is the newest mirrored release's", async () => {
    expect(await ask({ ...pointer(RELEASE), [ZIP]: "zip" })).toEqual({ mirror: ZIP });
  });

  it("is null when the release has none, or the mirror is unreachable or not itself", async () => {
    expect(await ask(pointer(RELEASE))).toEqual({ mirror: null });
    expect(await ask(null)).toEqual({ mirror: null });
    const elsewhere = "https://elsewhere.example/releases/v1.2.3";
    expect(
      await ask({ ...pointer(elsewhere), [`${elsewhere}/penguin-browser-extension.zip`]: "zip" }),
    ).toEqual({ mirror: null });
  });
});
