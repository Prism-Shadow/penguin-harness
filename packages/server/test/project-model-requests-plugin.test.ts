/**
 * Plugin-manifest wiring check for ProjectModelRequests on the assembled server:
 * a plugin declaring `requires` on `@prismshadow/penguin-server#ProjectModelRequests`
 * from `ModelToolsModule` resolves the capability at boot, streams a reply through a
 * loopback MMSP server, and records a usage row on the Session.
 */
import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { parseManifest } from "@prismshadow/penguin-core/kernel";
import type { ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { UniEvent } from "@prismshadow/mmsp";
import { PluginHost } from "@prismshadow/penguin-library-plugin/host";
import type { ProjectModelRequests } from "@prismshadow/penguin-library-project/model-requests";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { SessionCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import { startMmspServer, textReply } from "./fixtures/mmsp-server.js";

const PROJECT = "default_project";
const MODEL = { provider: "custom", modelId: "tool-model" };
/** One MMSP usage bucket of `n` text Tokens (MMSP 0.6.0 splits every bucket by modality). */
const text = (n: number) => ({ text: n, image: 0, video: 0, audio: 0, tool: 0 });
const USAGE = {
  cached_tokens: text(10),
  prompt_tokens: text(200),
  thoughts_tokens: text(30),
  response_tokens: text(40),
};

function toolsPlugin(): ModuleDef {
  return {
    manifest: parseManifest({
      name: "AcmeTools",
      requires: {
        requests: {
          iface: "@prismshadow/penguin-server#ProjectModelRequests",
          from: "ModelToolsModule",
        },
      },
      provides: {},
      contributes: {
        "HttpModule.routes": [{ id: "acme.routes", prefix: "/api/acme", auth: "user", order: 900 }],
      },
      children: [],
    }),
    create({ use }) {
      const requests = use.requests as ProjectModelRequests;
      const app = new Hono<AppEnv>();
      app.post("/run", async (c) => {
        const body = (await c.req.json()) as { sessionId?: string; text: string };
        const stop = new AbortController();
        let text = "";
        for await (const event of requests.stream(
          {
            projectId: PROJECT,
            ...(body.sessionId !== undefined ? { sessionId: body.sessionId } : {}),
            purpose: "@acme/tools:t2t",
          },
          MODEL,
          {
            messages: [{ role: "user", content_items: [{ type: "text.done", text: body.text }] }],
            signal: stop.signal,
          },
        )) {
          for (const item of (event as UniEvent).content_items) {
            if (item.type === "text.done") text += item.text;
          }
        }
        return c.json({ text });
      });
      return { api: {}, bind: { "acme.routes": app } };
    },
  };
}

describe("ProjectModelRequests plugin capability wiring", () => {
  it("resolves ProjectModelRequests through a plugin manifest and records Session usage", async () => {
    const mmsp = await startMmspServer((request) => {
      const prompt = request.messages[0]?.content_items[0]?.text;
      return textReply(`echo: ${prompt}`, USAGE);
    });
    const host = new PluginHost();
    host.use({ specifier: "@acme/tools", modules: [toolsPlugin()], replaces: [] });
    const t = await createTestApp({ plugins: host });
    try {
      const api = apiClient(t.app, (await loginAdmin(t.app)).cookie);
      const configured = await api.put(`/api/projects/${PROJECT}/models`, {
        providers: { custom: { clientType: "mmsp", baseUrl: mmsp.baseUrl, apiKey: "sk-tool-key" } },
        models: [
          { ...MODEL, pricing: { cacheRead: 1, cacheWrite: 2, output: 4 } },
          { provider: "custom", modelId: "chat-model" },
        ],
        defaultModel: { provider: "custom", modelId: "chat-model" },
      });
      expect(configured.status).toBe(200);

      const created = await api.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, {});
      expect(created.status).toBe(201);
      const sessionId = ((await created.json()) as SessionCreateResponse).session.sessionId;

      const res = await api.post("/api/acme/run", { sessionId, text: "hi" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ text: "echo: hi" });

      const rows = t.deps.db
        .prepare("SELECT session_id, purpose, output, status FROM usage_records WHERE purpose = ?")
        .all("@acme/tools:t2t") as Array<{
        session_id: string;
        purpose: string;
        output: number;
        status: string;
      }>;
      expect(rows).toEqual([
        { session_id: sessionId, purpose: "@acme/tools:t2t", output: 70, status: "completed" },
      ]);
    } finally {
      await t.cleanup();
      await mmsp.close();
    }
  });
});
