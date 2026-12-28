/**
 * Server HTTP routes, two-layer compaction config API, preview/queue compaction endpoints,
 * multi-shard carried-turn deduplication, auxiliary model billing, and `penguin config compaction`
 * CLI tests (PRFC-0046).
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Command } from "commander";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  projectConfigPath,
  requestBegin,
  requestEnd,
  saveProjectConfig,
  sessionMeta,
  systemConfigPath,
  tokenUsage,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type {
  AgentConfigResponse,
  CompactionConfigInspectResponse,
  CompactionPreviewResult,
  ProjectCreateResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { getMessages } from "../src/cli/index.js";
import { registerConfigCompactionCommand } from "@prismshadow/penguin-library-project/cli";
import {
  apiClient,
  createTestApp,
  makeTempRoot,
  makeTraceHarness,
  provisionUser,
  waitFor,
  writeTraceFile,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, startMockLLM } from "./live-session.js";

describe(
  "PRFC-0046 compaction HTTP API, trace dedup, billing, and config compaction CLI",
  { timeout: 30_000 },
  () => {
    let t: TestApp;
    let alice: ReturnType<typeof apiClient>;
    let projectId: string;
    let seq = 0;

    const compactionUrl = () => `/api/projects/${projectId}/compaction`;
    const configUrl = () => `/api/projects/${projectId}/agents/default_agent/config`;
    const configFile = () => systemConfigPath(t.root, projectId, "default_agent");
    const storedAgentCompaction = async (): Promise<Record<string, unknown> | undefined> =>
      (
        parseYaml(await fs.readFile(configFile(), "utf8")) as {
          compaction?: Record<string, unknown>;
        }
      ).compaction;

    beforeAll(async () => {
      t = await createTestApp({ titles: { maybeGenerate: () => {} } });
      const u = await provisionUser(t.app, "alice");
      alice = apiClient(t.app, u.cookie);
    });

    afterAll(async () => {
      await t.cleanup();
    });

    beforeEach(async () => {
      seq += 1;
      const created = (await (
        await alice.post("/api/projects", {
          projectId: `alice-prfc46_${seq}`,
          name: `PRFC46 ${seq}`,
        })
      ).json()) as ProjectCreateResponse;
      projectId = created.project.projectId;
    });

    it("GET / PUT / DELETE /api/projects/:projectId/compaction enforces strict write, pure read-only GET, zero api_key leak, and two-layer provenance", async () => {
      const projToml = projectConfigPath(t.root, projectId);
      const beforeToml = await fs.readFile(projToml, "utf8");

      // Pure read-only GET returns defaults and does NOT mutate .project_config.toml or expose api_key
      const res0 = await alice.get(`${compactionUrl()}?agentId=default_agent`);
      expect(res0.status).toBe(200);
      const rawText0 = await res0.text();
      expect(rawText0).not.toContain("api_key");
      const body0 = JSON.parse(rawText0) as CompactionConfigInspectResponse;
      expect(body0.scope).toBe("agent");
      expect(body0.resolved.mode).toBe("summarize");
      expect(body0.resolved.maxContextLengthSetting).toBe("auto");
      expect(body0.resolved.provenance.max_context_length).toBe("default");
      expect(await fs.readFile(projToml, "utf8")).toBe(beforeToml);

      // Unknown explicit model returns 404 model_not_found
      expect(
        (
          await alice.get(
            `${compactionUrl()}?agentId=default_agent&provider=nonexistent&modelId=nope`,
          )
        ).status,
      ).toBe(404);

      // Strict write rejects unknown / deprecated keys (`steps`, `pre_turn`, agent-only `prompt`)
      expect((await alice.put(compactionUrl(), { steps: [{ type: "summarize" }] })).status).toBe(
        400,
      );
      expect((await alice.put(compactionUrl(), { pre_turn: {} })).status).toBe(400);
      expect((await alice.put(compactionUrl(), { prompt: "agent only" })).status).toBe(400);
      expect((await alice.put(compactionUrl(), { post_turn_ratio: 0.4 })).status).toBe(400);

      // Valid Project PUT persists flat policy
      const putRes = await alice.put(compactionUrl(), {
        mode: "summarize",
        max_context_length: 120_000,
        post_turn_ratio: 0.85,
        retain_tokens: 10_000,
        prune_tool_outputs: {
          enabled: true,
          protect_recent_tokens: 20_000,
          strip_old_images: true,
        },
      });
      expect(putRes.status).toBe(200);

      // Agent override sets max_context_length: "auto" back over Project's 120_000
      const agentPut = await alice.put(configUrl(), {
        config: {
          compaction: {
            maxContextLength: "auto",
            retainTokens: 16_000,
          },
        },
      });
      expect(agentPut.status).toBe(200);
      const savedYaml = await storedAgentCompaction();
      expect(savedYaml?.max_context_length).toBe("auto");
      expect(savedYaml?.retain_tokens).toBe(16_000);

      // Joint inspection reflects Agent > Project > default provenance
      const inspectRes = await alice.get(`${compactionUrl()}?agentId=default_agent`);
      expect(inspectRes.status).toBe(200);
      const inspected = (await inspectRes.json()) as CompactionConfigInspectResponse;
      expect(inspected.resolved.maxContextLengthSetting).toBe("auto");
      expect(inspected.resolved.provenance.max_context_length).toBe("agent");
      expect(inspected.resolved.postTurnRatio).toBe(0.85);
      expect(inspected.resolved.provenance.post_turn_ratio).toBe("project");
      expect(inspected.resolved.retainTokens).toBe(16_000);
      expect(inspected.resolved.provenance.retain_tokens).toBe("agent");

      // DELETE resets Project layer cleanly
      const delRes = await alice.delete(compactionUrl());
      expect(delRes.status).toBe(200);
      const afterDel = (await (
        await alice.get(`${compactionUrl()}?agentId=default_agent`)
      ).json()) as CompactionConfigInspectResponse;
      expect(afterDel.projectLayer).toEqual({});
      expect(afterDel.resolved.postTurnRatio).toBeUndefined();
    });

    it("a change of the Project's policy names each Agent that keeps its own, and the command that ends that", async () => {
      const seeded = { max_context_length: 256_000, mode: "summarize", prune_tool_outputs: false };
      const before = `${await fs.readFile(configFile(), "utf8")}\ncompaction: ${JSON.stringify(seeded)}\n`;
      await fs.writeFile(configFile(), before);

      const put = async (compaction: Record<string, unknown>) =>
        (await (
          await alice.put(compactionUrl(), compaction)
        ).json()) as CompactionConfigInspectResponse;
      const answer = await put({
        patch: {
          max_context_length: 90_000,
          retain_tokens: 100,
          prune_tool_outputs: { enabled: true, protect_recent_tokens: 10 },
        },
      });
      expect(answer.resolved.maxContextLength).toBe(90_000);
      const command = `penguin config compaction set --project-id ${projectId} --agent-id default_agent --clear-max-context-length --clear-prune-tool-outputs`;
      expect(answer.overriddenBy).toEqual([
        {
          agentId: "default_agent",
          fields: ["max_context_length", "prune_tool_outputs.enabled"],
          clearCommand: command,
        },
      ]);
      expect(await fs.readFile(configFile(), "utf8")).toBe(before);
      expect(await put({ patch: { retain_tokens: 200 } })).not.toHaveProperty("overriddenBy");

      // The CLI says the same without a server, and its command does what it says.
      const run = async (args: string[], lang: "en" | "zh" = "en"): Promise<string> => {
        const chunks: string[] = [];
        const spy = vi
          .spyOn(process.stdout, "write")
          .mockImplementation((c) => chunks.push(String(c)) > 0);
        try {
          const cmd = new Command("compaction").exitOverride();
          registerConfigCompactionCommand(cmd, getMessages(lang));
          await cmd.parseAsync(["node", "compaction", ...args, "--root", t.root]);
        } finally {
          spy.mockRestore();
        }
        return chunks.join("");
      };
      const set = ["set", "--project-id", projectId, "--max-context-length", "80000"];
      const own = `${command.replace(" --clear-prune-tool-outputs", "")}\n`;
      expect(await run(set)).toContain(`Agent default_agent, which has its own max_context_length`);
      expect(await run(set, "zh")).toContain("对 Agent default_agent 不生效");
      expect(await run(set)).toContain(own);
      await run(own.trim().split(" ").slice(3));
      expect(await run(set)).not.toContain("default_agent");
      expect((await storedAgentCompaction())?.max_context_length).toBeUndefined();
    });

    it("Agent config PUT accepts flat PRFC-0046 fields + null clearing and rejects deprecated steps/preTurn with 400", async () => {
      // Rejects deprecated steps / preTurn
      expect(
        (
          await alice.put(configUrl(), {
            config: { compaction: { steps: [{ type: "summarize" }] } },
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await alice.put(configUrl(), {
            config: { compaction: { preTurn: { mask_observations: {} } } },
          })
        ).status,
      ).toBe(400);

      // Accepts valid flat PRFC-0046 DTO fields
      const okPut = await alice.put(configUrl(), {
        config: {
          compaction: {
            mode: "summarize",
            maxContextLength: 96_000,
            postTurnRatio: 0.8,
            maxConsecutiveFailures: 2,
            pruneToolOutputs: {
              enabled: true,
              protect_recent_tokens: 15_000,
              strip_old_images: true,
            },
            retainTokens: 6_000,
            restoreState: {
              recent_files: true,
              scratchpad_plan: false,
              background_tasks: true,
            },
          },
        },
      });
      expect(okPut.status).toBe(200);
      const body = (await okPut.json()) as AgentConfigResponse;
      expect(body.config.compaction?.maxContextLength).toBe(96_000);
      expect(body.config.compaction?.postTurnRatio).toBe(0.8);
      expect(body.config.compaction?.retainTokens).toBe(6_000);

      // Explicit null clears optional fields back to inheritance
      const clearPut = await alice.put(configUrl(), {
        config: {
          compaction: {
            postTurnRatio: null,
            retainTokens: null,
          },
        },
      });
      expect(clearPut.status).toBe(200);
      const yamlAfter = await storedAgentCompaction();
      expect(yamlAfter?.post_turn_ratio).toBeUndefined();
      expect(yamlAfter?.retain_tokens).toBeUndefined();
      expect(yamlAfter?.max_context_length).toBe(96_000);
    });

    it("POST /compact validates focus/whenBusy and POST /compact/preview returns read-only dry-run without LLM calls or writes", async () => {
      const mock = await startMockLLM((n) =>
        n === 1 ? "initial reply" : "[summary]focused summary[/summary]",
      );
      try {
        const modelPut = await alice.put(`/api/projects/${projectId}/models`, {
          defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
          models: [
            {
              provider: "custom",
              modelId: MOCK_MODEL_ID,
              clientType: "ant-messages",
              baseUrl: mock.url,
              apiKey: "test-key",
              contextWindow: 128_000,
            },
          ],
        });
        expect(modelPut.status).toBe(200);

        const createRes = await alice.post(
          `/api/projects/${projectId}/agents/default_agent/sessions`,
          {
            provider: "custom",
            modelId: MOCK_MODEL_ID,
          },
        );
        expect(createRes.status).toBe(201);
        const created = (await createRes.json()) as SessionCreateResponse;
        const sid = created.session.sessionId;

        const waitUntilIdle = async (minRequests: number): Promise<void> => {
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline) {
            if (mock.requests.length >= minRequests) {
              const s = (await (await alice.get(`/api/sessions/${sid}`)).json()) as {
                session: { status: string };
              };
              if (s.session.status === "idle") return;
            }
            await new Promise((r) => setTimeout(r, 10));
          }
          throw new Error(`Timed out waiting for session idle (requests=${mock.requests.length})`);
        };

        // Run 1 turn so the session has committed history
        expect(
          (
            await alice.post(`/api/sessions/${sid}/tasks`, {
              input: [{ type: "text", text: "hi" }],
            })
          ).status,
        ).toBe(202);
        await waitUntilIdle(1);
        expect(mock.requests).toHaveLength(1);

        // Every file of the Project, its Traces included, as it was before the preview.
        const folder = path.dirname(projectConfigPath(t.root, projectId));
        const files = async () => {
          const names = (await fs.readdir(folder, { recursive: true, withFileTypes: true }))
            .filter((entry) => entry.isFile())
            .map((entry) => path.join(entry.parentPath, entry.name))
            .sort();
          return Promise.all(
            names.map(async (name) => {
              const { size, mtimeMs } = await fs.stat(name);
              return `${name} ${size} ${mtimeMs}`;
            }),
          );
        };
        const filesBefore = await files();
        expect(filesBefore.some((line) => line.includes(sid))).toBe(true);

        // Preview runs with ZERO LLM calls and returns structured automatic_checkpoint + manual_compact_plan
        const prevRes = await alice.post(`/api/sessions/${sid}/compact/preview`, {
          focus: "keep API surface",
        });
        expect(prevRes.status).toBe(200);
        const preview = (await prevRes.json()) as CompactionPreviewResult;
        expect(preview.session.sessionId).toBe(sid);
        expect(preview.manual_compact_plan.available).toBe(true);
        expect(preview.manual_compact_plan.focus).toBe("keep API surface");
        expect(mock.requests).toHaveLength(1);
        expect(await files()).toEqual(filesBefore);

        // Validation errors on /compact
        expect(
          (await alice.post(`/api/sessions/${sid}/compact`, { focus: "x".repeat(4001) })).status,
        ).toBe(400);
        expect(
          (await alice.post(`/api/sessions/${sid}/compact`, { whenBusy: "bogus" })).status,
        ).toBe(400);

        // Valid manual /compact runs summarization with focus
        const compRes = await alice.post(`/api/sessions/${sid}/compact`, {
          focus: "keep API surface",
          whenBusy: "reject",
        });
        expect(compRes.status).toBe(202);
        await waitUntilIdle(2);
        expect(mock.requests).toHaveLength(2);
      } finally {
        await mock.close();
      }
    });

    it("deduplicates carried pre-open turns across multi-shard Trace reads while rendering them in standalone single-shard imports", async () => {
      const root = await makeTempRoot();
      try {
        const harness = await makeTraceHarness(root);
        const sid = "20261202_120000_dedup001";
        const dateDir = "2026-12-02";

        const meta1 = sessionMeta({
          session_id: sid,
          provider: "custom",
          model_id: "primary-model",
          model_context_window: 128_000,
          system_prompt: "sys",
          agent_state: "/tmp/state",
          workspace: "/tmp/ws",
          source: "user",
        });
        const carriedUser = userText("Carried turn user prompt");
        const carriedAsst = assistantText("Carried turn assistant reply");

        const shard1: AmspRecord[] = [
          meta1,
          requestBegin(),
          carriedUser,
          carriedAsst,
          requestEnd("completed"),
          tokenUsage(
            { cache_read: 0, cache_write: 0, output: 10, total: 100 },
            { cache_read: 0, cache_write: 0, output: 10, total: 100 },
          ),
          compactionBegin({ reason: "context", mode: "summarize", context: 100, turns: 1 }),
          requestBegin(undefined, { provider: "aux", modelId: "mini", isolated: true }),
          tokenUsage(
            { cache_read: 0, cache_write: 0, output: 5, total: 120 },
            { cache_read: 0, cache_write: 0, output: 5, total: 20 },
          ),
          requestEnd("completed"),
          userText("[context_summary]\nSummary body\n[/context_summary]", "harness"),
          carriedUser,
          carriedAsst,
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        ];

        const shard2: AmspRecord[] = [
          meta1,
          userText("[context_summary]\nSummary body\n[/context_summary]", "harness"),
          carriedUser,
          carriedAsst,
          requestBegin(),
          userText("Fresh shard 2 prompt"),
          assistantText("Fresh shard 2 reply"),
          requestEnd("completed"),
          tokenUsage(
            { cache_read: 0, cache_write: 0, output: 10, total: 150 },
            { cache_read: 0, cache_write: 0, output: 10, total: 30 },
          ),
        ];

        // Multi-shard session: carried turn exists in shard1 -> MUST appear only ONCE!
        await writeTraceFile(root, "p1", "a1", dateDir, sid, 1, shard1);
        await writeTraceFile(root, "p1", "a1", dateDir, sid, 2, shard2);
        const multi = await harness.service.readMessages("p1", "a1", sid);
        const carriedUserMatches = multi.filter(
          (m) =>
            m.type === "model_msg" &&
            (m.payload as { text?: string }).text === "Carried turn user prompt",
        );
        expect(carriedUserMatches).toHaveLength(1);
        expect(
          multi.some(
            (m) =>
              m.type === "model_msg" &&
              (m.payload as { text?: string }).text === "Fresh shard 2 prompt",
          ),
        ).toBe(true);

        // Standalone single-shard session (only _002.jsonl present): carried turn renders normally!
        const singleSid = "20261202_120001_alone002";
        const standaloneShard2 = shard2.map((r) =>
          r.type === "session_meta"
            ? { ...r, payload: { ...r.payload, session_id: singleSid } }
            : r,
        );
        await writeTraceFile(root, "p1", "a1", dateDir, singleSid, 2, standaloneShard2);
        const single = await harness.service.readMessages("p1", "a1", singleSid);
        expect(
          single.some(
            (m) =>
              m.type === "model_msg" &&
              (m.payload as { text?: string }).text === "Carried turn user prompt",
          ),
        ).toBe(true);
      } finally {
        await fs.rm(root, { recursive: true, force: true });
      }
    });

    it("penguin config compaction CLI edits Project vs explicit --agent-id and NEVER infers --agent-id from PENGUIN_AGENT_ID", async () => {
      const prevRoot = process.env.PENGUIN_HOME;
      const prevAgentEnv = process.env.PENGUIN_AGENT_ID;
      const prevProjEnv = process.env.PENGUIN_PROJECT_ID;
      process.env.PENGUIN_HOME = t.root;
      process.env.PENGUIN_PROJECT_ID = projectId;
      // Set PENGUIN_AGENT_ID to prove `penguin config compaction` ignores it!
      process.env.PENGUIN_AGENT_ID = "default_agent";

      const runCli = async (args: string[]): Promise<string> => {
        const chunks: string[] = [];
        const spy = vi.spyOn(process.stdout, "write").mockImplementation((c) => {
          chunks.push(String(c));
          return true;
        });
        try {
          const cmd = new Command("compaction");
          cmd.exitOverride();
          registerConfigCompactionCommand(cmd, getMessages("en"));
          await cmd.parseAsync(["node", "compaction", ...args]);
          return chunks.join("");
        } finally {
          spy.mockRestore();
        }
      };

      try {
        // Without --agent-id, MUST target Project scope despite PENGUIN_AGENT_ID being set!
        const setOut = await runCli([
          "set",
          "--project-id",
          projectId,
          "--max-context-length",
          "111000",
          "--post-turn-ratio",
          "0.85",
          "--json",
        ]);
        const setJson = JSON.parse(setOut) as CompactionConfigInspectResponse;
        expect(setJson.scope).toBe("project");
        expect(setJson.agentId).toBeUndefined();
        expect(setJson.resolved.maxContextLength).toBe(111_000);
        // Agent YAML must still have NO compaction override
        expect(await storedAgentCompaction()).toBeUndefined();

        // Explicit --agent-id targets Agent scope
        const agentOut = await runCli([
          "set",
          "--project-id",
          projectId,
          "--agent-id",
          "default_agent",
          "--max-context-length",
          "auto",
          "--json",
        ]);
        const agentJson = JSON.parse(agentOut) as CompactionConfigInspectResponse;
        expect(agentJson.scope).toBe("agent");
        expect(agentJson.agentId).toBe("default_agent");
        expect(agentJson.resolved.maxContextLengthSetting).toBe("auto");
        expect(agentJson.resolved.provenance.max_context_length).toBe("agent");
        expect(agentJson.resolved.provenance.post_turn_ratio).toBe("project");

        // Reset Agent scope removes Agent override while keeping Project default
        await runCli(["reset", "--project-id", projectId, "--agent-id", "default_agent", "--json"]);
        const showAfterReset = JSON.parse(
          await runCli([
            "show",
            "--project-id",
            projectId,
            "--agent-id",
            "default_agent",
            "--json",
          ]),
        ) as CompactionConfigInspectResponse;
        expect(showAfterReset.resolved.maxContextLength).toBe(111_000);
        expect(showAfterReset.resolved.provenance.max_context_length).toBe("project");
      } finally {
        if (prevRoot === undefined) delete process.env.PENGUIN_HOME;
        else process.env.PENGUIN_HOME = prevRoot;
        if (prevAgentEnv === undefined) delete process.env.PENGUIN_AGENT_ID;
        else process.env.PENGUIN_AGENT_ID = prevAgentEnv;
        if (prevProjEnv === undefined) delete process.env.PENGUIN_PROJECT_ID;
        else process.env.PENGUIN_PROJECT_ID = prevProjEnv;
      }
    });

    it("serializes concurrent Project patches, preserves untouched legacy Agent YAML on clear, sanitizes YAML warnings, and reads unmigrated legacy roots offline", async () => {
      // 1. Concurrent Project compaction patches must serialize without losing either edit.
      const [r1, r2] = await Promise.all([
        alice.put(`/api/projects/${projectId}/compaction`, {
          patch: { post_turn_ratio: 0.85 },
        }),
        alice.put(`/api/projects/${projectId}/compaction`, {
          patch: { retain_tokens: 12000 },
        }),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const inspectAfterConcurrent = (await (
        await alice.get(`/api/projects/${projectId}/compaction`)
      ).json()) as CompactionConfigInspectResponse;
      expect(inspectAfterConcurrent.resolved.postTurnRatio).toBe(0.85);
      expect(inspectAfterConcurrent.resolved.retainTokens).toBe(12000);

      // 2. Agent PUT clearing `prompt` with untouched legacy `max_context_length: 0` succeeds (200)
      //    and preserves the untouched legacy YAML field.
      const agentYamlPath = systemConfigPath(t.root, projectId, "default_agent");
      const origYaml = await fs.readFile(agentYamlPath, "utf8");
      try {
        await fs.writeFile(
          agentYamlPath,
          `${origYaml}\ncompaction:\n  max_context_length: 0\n  prompt: "custom prompt"\n`,
          "utf8",
        );
        const clearPromptRes = await alice.put(
          `/api/projects/${projectId}/agents/default_agent/config`,
          { config: { compaction: { prompt: null } } },
        );
        expect(clearPromptRes.status).toBe(200);
        const updatedYaml = await fs.readFile(agentYamlPath, "utf8");
        expect(updatedYaml).toContain("max_context_length: 0");
        expect(updatedYaml).not.toContain("custom prompt");

        // 3. Broken Agent YAML containing a secret emits a safe syntax warning with ZERO secret leak.
        await fs.writeFile(
          agentYamlPath,
          "tools:\n  mcpServers:\n    - env:\n        SECRET: sk-super-secret-9999\n      broken: [unclosed\n",
          "utf8",
        );
        const brokenInspect = (await (
          await alice.get(`/api/projects/${projectId}/compaction?agentId=default_agent`)
        ).json()) as CompactionConfigInspectResponse;
        expect(brokenInspect.warnings.some((w) => w.includes("system_config.yaml"))).toBe(true);
        expect(brokenInspect.warnings.join("\n")).not.toContain("sk-super-secret-9999");
      } finally {
        await fs.writeFile(agentYamlPath, origYaml, "utf8");
      }

      // 4. Offline `show` reads unmigrated legacy `<root>/<projectId>` read-only without creating `projects/`.
      const legacyRoot = await makeTempRoot();
      try {
        const legacyProjDir = path.join(legacyRoot, "legacy_proj");
        const legacyAgentState = path.join(legacyProjDir, "agents", "default_agent", "agent_state");
        await fs.mkdir(legacyAgentState, { recursive: true });
        await fs.writeFile(
          path.join(legacyProjDir, ".project_config.toml"),
          "[compaction]\nretain_tokens = 24000\n",
          "utf8",
        );
        await fs.writeFile(
          path.join(legacyAgentState, "system_config.yaml"),
          "compaction:\n  post_turn_ratio: 0.75\n",
          "utf8",
        );
        const prog = new Command("compaction");
        prog.exitOverride();
        registerConfigCompactionCommand(prog, getMessages("en"));
        let stdout = "";
        const origWrite = process.stdout.write.bind(process.stdout);
        process.stdout.write = ((chunk: string | Uint8Array): boolean => {
          stdout += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
          return true;
        }) as typeof process.stdout.write;
        try {
          await prog.parseAsync([
            "node",
            "compaction",
            "show",
            "--root",
            legacyRoot,
            "--project-id",
            "legacy_proj",
            "--agent-id",
            "default_agent",
            "--json",
          ]);
        } finally {
          process.stdout.write = origWrite;
        }
        const legacyShow = JSON.parse(stdout) as CompactionConfigInspectResponse;
        expect(legacyShow.resolved.retainTokens).toBe(24000);
        expect(legacyShow.resolved.postTurnRatio).toBe(0.75);
        expect(legacyShow.resolved.provenance.retain_tokens).toBe("project");
        expect(legacyShow.resolved.provenance.post_turn_ratio).toBe("agent");
      } finally {
        await fs.rm(legacyRoot, { recursive: true, force: true });
      }

      // 5. M11: connected Agent `--clear-protect-recent-tokens` preserves nested null deletion marker
      //    when another pruning override (`prune_tool_outputs.enabled`) is present.
      const seedRes = await alice.put(configUrl(), {
        config: {
          compaction: {
            pruneToolOutputs: { enabled: true, protect_recent_tokens: 15_000 },
          },
        },
      });
      expect(seedRes.status).toBe(200);
      // Send partial nested clear `{ pruneToolOutputs: { protect_recent_tokens: null } }`.
      const clearRes = await alice.put(configUrl(), {
        config: {
          compaction: {
            pruneToolOutputs: { protect_recent_tokens: null },
          },
        },
      });
      expect(clearRes.status).toBe(200);
      const inspectAfter = await alice.get(`${compactionUrl()}?agentId=default_agent`);
      expect(inspectAfter.status).toBe(200);
      const inspectBody = (await inspectAfter.json()) as CompactionConfigInspectResponse;
      const agentPrune = (inspectBody.agentLayer?.prune_tool_outputs ?? {}) as Record<
        string,
        unknown
      >;
      expect(agentPrune.enabled).toBe(true);
      expect(agentPrune.protect_recent_tokens).toBeUndefined();
    });
  },
);
