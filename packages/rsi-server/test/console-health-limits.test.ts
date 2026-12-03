/**
 * Console source health and write bounds:
 * - Given a pull source, health probes /v1/info and skills.pull and returns active Skills.
 * - Given a push source, health reports its latest session sync state.
 * - Given a pull source without an endpoint, or an adapter that fails info/skills, health is not ok.
 * - Given a console JSON write over 2 MiB, the request is refused with 413 before parsing.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { admin, openStack } from "./helpers.js";

const OVERSIZED_PADDING = 2 * 1024 * 1024;

function bearer(token: string, json = false): Record<string, string> {
  return {
    authorization: `Bearer ${token}`,
    ...(json ? { "content-type": "application/json" } : {}),
  };
}

describe("console source health and write bounds", () => {
  const stacks: Array<{ close: () => Promise<void> }> = [];

  afterEach(async () => {
    while (stacks.length > 0) await stacks.pop()!.close();
  });

  it("reports active Skills for pull sources and sync state for push sources", async () => {
    let mode: "ok" | "info-fail" | "skills-fail" = "ok";
    const adapter = createServer((req, res) => {
      if (req.url === "/v1/info") {
        if (mode === "info-fail") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "unauthorized", message: "bad token" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ source_id: "src-pull" }));
        return;
      }
      if (req.url === "/v1/skills/pull") {
        if (mode === "skills-fail") {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { code: "unauthorized", message: "bad token" } }));
          return;
        }
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify({
            pulled_at: "2026-12-03T00:00:00.000Z",
            skills: [{ name: "review-helper", content_sha256: "a".repeat(64) }],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => adapter.listen(0, "127.0.0.1", resolve));
    const port = (adapter.address() as AddressInfo).port;
    try {
      const stack = await openStack();
      stacks.push(stack);
      await admin(stack.app, "/admin/v1/sources", {
        method: "POST",
        body: JSON.stringify({
          source_id: "src-pull",
          project_id: "p1",
          harness_type: "codex",
          connection_modes: ["push", "pull"],
          endpoint_url: `http://127.0.0.1:${port}`,
          control_token: "adapter-secret",
        }),
      });
      await admin(stack.app, "/admin/v1/sources", {
        method: "POST",
        body: JSON.stringify({
          source_id: "src-push",
          project_id: "p1",
          harness_type: "codex",
          connection_modes: ["push"],
        }),
      });
      await admin(stack.app, "/admin/v1/sources", {
        method: "POST",
        body: JSON.stringify({
          source_id: "src-broken",
          project_id: "p1",
          harness_type: "codex",
          connection_modes: ["push", "pull"],
        }),
      });
      const minted = await admin(stack.app, "/admin/v1/console-tokens", {
        method: "POST",
        body: JSON.stringify({ project_id: "p1", name: "health-wb" }),
      });
      const con = ((await minted.json()) as { secret: string }).secret;

      const health = async (sourceId: string) => {
        const res = await stack.app.request(`/console/v1/sources/${sourceId}/health`, {
          headers: bearer(con),
        });
        expect(res.status).toBe(200);
        return (await res.json()) as Record<string, unknown>;
      };

      expect(await health("src-pull")).toMatchObject({
        ok: true,
        mode: "pull",
        info: { source_id: "src-pull" },
        active_skills: [{ name: "review-helper" }],
      });
      expect(await health("src-push")).toMatchObject({
        ok: true,
        mode: "push",
        last_synced_at: null,
        sync_state: null,
      });
      expect(await health("src-broken")).toMatchObject({
        ok: false,
        mode: "pull",
        error: { code: "source_unavailable" },
      });

      mode = "info-fail";
      expect(await health("src-pull")).toMatchObject({
        ok: false,
        mode: "pull",
        error: { code: "unauthorized" },
      });

      mode = "skills-fail";
      expect(await health("src-pull")).toMatchObject({
        ok: false,
        mode: "pull",
        info: { source_id: "src-pull" },
        error: { code: "unauthorized" },
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        adapter.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  it("refuses a console write body over 2 MiB", async () => {
    const stack = await openStack();
    stacks.push(stack);
    const minted = await admin(stack.app, "/admin/v1/console-tokens", {
      method: "POST",
      body: JSON.stringify({
        project_id: "p1",
        name: "limit-wb",
        scopes: ["sources:manage", "experiment:read"],
      }),
    });
    const con = ((await minted.json()) as { secret: string }).secret;
    const res = await stack.app.request("/console/v1/sources/src-limit", {
      method: "PUT",
      headers: bearer(con, true),
      body: JSON.stringify({ harness_type: "codex", padding: "x".repeat(OVERSIZED_PADDING) }),
    });
    expect(res.status).toBe(413);
    expect(await res.json()).toMatchObject({ error: { code: "payload_too_large" } });
  });
});
