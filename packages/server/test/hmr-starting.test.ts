/**
 * What answers when there is no App: the entry's window before one exists, and the seam
 * finding no generation current. The seam's own case is pinned in hmr-http-seam.test.ts.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bindServer } from "../src/hmr/listener.js";
import { noPlatformResponse, startingResponse } from "../src/hmr/starting.js";

describe("the answers with no App behind them", () => {
  it("asks for a retry while starting, because that window ends by itself", async () => {
    const res = startingResponse();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("1");
    // Never cached: the next request has to reach the App, not this answer.
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("penguin-server is starting");
  });

  it("gives a browser a page that asks again by itself, in its language", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "penguin-starting-"));
    const server = await bindServer({ host: "127.0.0.1", port: 0, root });
    try {
      const open = (language: string) =>
        fetch(`http://127.0.0.1:${server.port}/chat/s1?tab=files&q=1`, {
          headers: { accept: "text/html,*/*;q=0.8", "accept-language": language },
        });
      const page = await open("en-US,zh;q=0.5");
      expect([page.status, page.headers.get("retry-after")]).toEqual([503, "1"]);
      expect(page.headers.get("cache-control")).toBe("no-store");
      expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
      const html = await page.text();
      // Without the address, a browser that stands at one with a #fragment never asks again.
      expect(html).toContain('content="2;url=./s1?tab=files&amp;q=1"');
      expect(html).toContain('<html lang="en">');
      expect(await (await open("zh-CN,en;q=0.5")).text()).toContain('<html lang="zh-CN">');
    } finally {
      await server.close();
      await rm(root, { recursive: true });
    }
  });

  it.each([
    ["GET", "*/*"],
    ["GET", "application/json"],
    ["POST", "text/html"],
  ])("gives a client that opens no page the plain words (%s, %s)", async (method, accept) => {
    const res = startingResponse(new Request("http://127.0.0.1/", { method, headers: { accept } }));
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(await res.text()).toBe("penguin-server is starting");
  });

  it("names the fault and promises no retry when no platform is running", async () => {
    const res = noPlatformResponse("the packaged platform failed to boot");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBeNull();
    expect(await res.text()).toContain("the packaged platform failed to boot");
  });
});
