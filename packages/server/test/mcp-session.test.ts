/**
 * A Session's MCP server through the whole app: the session plugin as it is built (it carries
 * its own copy of core), a loopback model (live-session.ts) and a local MCP server.
 *
 * - Given a server that ends during a call, that call fails and is not sent again, and the next
 *   call in the same Task reaches a new process.
 * - Given a result that repeats a vault value, the model is sent its reference.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { SessionCreateResponse } from "../src/api/types.js";
import { apiClient, createTestApp, loginAdmin, waitFor } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

const FIXTURE = fileURLToPath(
  new URL("../../core/test/fixtures/mcp-odd-server.mjs", import.meta.url),
);
const AGENT = "/api/projects/default_project/agents/default_agent";
const VAULT_VALUE = "a-vault-value-for-tests";

describe("a Session's MCP server through the built session plugin", { timeout: 30_000 }, () => {
  let app: TestApp | undefined;
  let model: MockLLM | undefined;
  afterEach(async () => {
    await app?.deps.manager.shutdown();
    await app?.cleanup();
    await model?.close();
  });

  it("is started again for the call after the one it ended in, and shows no vault value", async () => {
    const calls = ["die", "leak"];
    model = await startMockLLM((n) =>
      n <= calls.length
        ? { toolUse: { id: `toolu_${n}`, name: `mcp__odd__${calls[n - 1]}`, input: {} } }
        : "done",
    );
    app = await createTestApp({ titles: { maybeGenerate: () => {} } });
    const admin = apiClient(app.app, (await loginAdmin(app.app)).cookie);
    const log = path.join(app.root, "odd.log");
    const saves = [
      await admin.put("/api/projects/default_project/models", {
        defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
        models: [
          {
            provider: "custom",
            modelId: MOCK_MODEL_ID,
            clientType: "ant-messages",
            baseUrl: model.url,
            apiKey: "sk-test",
            contextWindow: 200_000,
          },
        ],
      }),
      await admin.put(`${AGENT}/vault`, { entries: [{ key: "ODD_KEY", value: VAULT_VALUE }] }),
      await admin.put(`${AGENT}/config`, {
        config: {
          mcpServers: [
            {
              name: "odd",
              config: {
                command: process.execPath,
                args: [FIXTURE],
                env: { ODD_LOG: log, ODD_SECRET: "${ODD_KEY}" },
              },
            },
          ],
        },
      }),
    ];
    expect(saves.map((res) => res.status)).toEqual([200, 200, 200]);

    const created = await admin.post(`${AGENT}/sessions`, { approvalMode: "allow-all" });
    const { session } = (await created.json()) as SessionCreateResponse;
    const task = await admin.post(`/api/sessions/${session.sessionId}/tasks`, {
      input: [{ type: "text", text: "go" }],
    });
    expect(task.status).toBeLessThan(300);
    await waitFor(() => model!.requests.length === 3, 15_000);

    expect((await fs.readFile(log, "utf8")).replace(/\d+/g, "N").trim().split("\n")).toEqual([
      "start N",
      "call die",
      "start N",
      "call leak",
    ]);
    const sent = requestText(model.requests[2]!);
    expect(sent).toMatch(/was not sent again/);
    expect(sent).toContain("${ODD_KEY}");
    expect(sent).not.toContain(VAULT_VALUE);
  });
});
