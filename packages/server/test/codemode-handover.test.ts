/**
 * - A compatible platform swap keeps the pending file review, which can still be approved.
 * - An incompatible pool stops the old run and withdraws its review without writing the file.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import {
  createAgent,
  saveProjectConfig,
  systemConfigPath,
  userText,
} from "@prismshadow/penguin-core";
import type { CodemodeWorkerPool } from "@prismshadow/penguin-core/codemode";
import { parse, stringify } from "yaml";
import { CODEMODE_POOL_RESOURCE_ID, CODEMODE_RESOURCE_GROUP } from "../src/codemode/pool-module.js";
import {
  RESOURCE_IFACES_RESOURCE_ID,
  type Interfaces,
  type Reassembly,
} from "../src/hmr/capabilities.js";
import { subscribeNestedApprovals } from "@prismshadow/penguin-library-session/runtime/codemode-clients";
import type { SessionManager } from "@prismshadow/penguin-library-platform/session-manager";
import { createTestApp, waitFor } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";

it.each([true, false])(
  "handles the pending CodeMode review across a platform swap (compatible: %s)",
  async (compatible) => {
    const t = await createTestApp();
    const projectId = "default_project";
    const agentId = "default_agent";
    const sessionId = "session-2026-12-03-10-00-00-0000c0de";
    const workspace = path.join(t.root, "codemode-workspace");
    const file = path.join(workspace, "review.txt");
    const mock = await startMockLLM((attempt) =>
      attempt === 1
        ? {
            toolUse: {
              id: "toolu_review",
              name: "codemode",
              input: {
                description: "Write one file",
                code: 'await tools.write_file({file_path:"review.txt",content:"approved"});',
              },
            },
          }
        : "Done.",
    );
    const channel = t.deps.channels.get(sessionId);
    const unsubscribe = subscribeNestedApprovals(channel);
    const events: unknown[] = [];
    const off = channel.subscribe(({ data, event }) => {
      const frame = JSON.parse(data);
      if (event === "server_event" || frame.payload?.type === "tool_call_output")
        events.push(frame);
    });
    try {
      await fs.mkdir(workspace);
      await saveProjectConfig(t.root, projectId, {
        default_model: { provider: "custom", model_id: MOCK_MODEL_ID },
        models: [
          {
            provider: "custom",
            model_id: MOCK_MODEL_ID,
            context_window: 200_000,
            api_key: "sk-mock",
            base_url: mock.url,
          },
        ],
      });
      await createAgent({ root: t.root, projectId, agentId });
      const configPath = systemConfigPath(t.root, projectId, agentId);
      const config = parse(await fs.readFile(configPath, "utf8"));
      config.codemode = { mode: "on" };
      await fs.writeFile(configPath, stringify(config));
      const now = new Date().toISOString();
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId,
        workspace,
        provider: "custom",
        modelId: MOCK_MODEL_ID,
        approvalMode: "allow-all",
        title: "File review",
        createdAt: now,
        lastActiveAt: now,
      });
      await t.deps.manager.startTask(sessionId, [userText("Prepare the file.")]);
      await waitFor(
        () =>
          t.deps.manager.pendingApprovalCount(sessionId) > 0 ||
          t.deps.manager.statusOf(sessionId) === "idle",
      );
      const [approval] = t.deps.manager.pendingApprovals(sessionId);
      expect(approval, JSON.stringify({ requests: mock.requests.length, events })).toBeDefined();
      await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });

      const resources = t.deps.hmr.resources;
      const before = resources.claim<CodemodeWorkerPool>(CODEMODE_POOL_RESOURCE_ID)!;
      if (!compatible) {
        const declared = resources.claim<Interfaces>(RESOURCE_IFACES_RESOURCE_ID)!;
        resources.register(RESOURCE_IFACES_RESOURCE_ID, {
          ...declared,
          [CODEMODE_RESOURCE_GROUP]: [],
        });
      }
      const reassembly = t.deps.tree.api<Reassembly>("RuntimeModule", "Reassembly");
      expect(await reassembly.reassemble()).toBe(true);
      const current = (await t.deps.hmr.ensure()).api.business()!;
      const after = current.api<SessionManager>("SessionRuntimeModule", "Sessions");
      const approvalId = approval!.toolCall.payload.tool_call_id;
      if (compatible) {
        expect(after.decideApproval(sessionId, approvalId, "allow")).toBe(true);
        await waitFor(() => after.statusOf(sessionId) === "idle");
        expect(await fs.readFile(file, "utf8")).toBe("approved");
      } else {
        expect(after.decideApproval(sessionId, approvalId, "allow")).toBe(false);
        await waitFor(() => before.getStats().totalLiveWorkers === 0);
        expect(after.pendingApprovals(sessionId)).toEqual([]);
        await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
      }
    } finally {
      off();
      unsubscribe();
      await t.cleanup();
      await mock.close();
    }
  },
);
