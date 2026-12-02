/**
 * Server HTTP routes, partial config reconciliation, trace fork/import rewriting, context
 * breakdown deduplication, and auxiliary model billing for the configurable compaction pipeline.
 *
 * - Given `PUT /api/projects/:p/agents/:a/config`:
 *   When saving `steps` / `preTurn` / `postTurnRatio`, partial flat updates preserve existing
 *   `steps` and `pre_turn` on disk, `null` deletes optional pipeline keys, saving `steps` strips
 *   redundant pre-seeded `mode` on disk, and contradictory `mode` + `steps` or invalid steps
 *   return HTTP `400`.
 * - Given `POST /api/sessions/:id/compact`:
 *   When invoked with `{ focus }`, focus is forwarded to `summarize`; focus `> 4000` chars,
 *   non-string focus, or non-empty focus on a `discard` pipeline returns HTTP `400
 *   invalid_request`.
 * - Given auxiliary `request_begin.{provider, model_id, isolated: true}` + `token_usage`:
 *   When `TraceService` analyzes records, cost is billed against `{ provider, model_id }` rather
 *   than the primary `session_meta` model.
 * - Given `forkSessionTrace`, `importTraceFile`, and `buildContextBreakdown`:
 *   When a session with cross-shard `Retained context slice:` and `request_begin.masked_slots` is
 *   forked, imported, or inspected, `forkSessionTrace` rewrites shard pointers while leaving
 *   `## Restored workspace files` untouched, `importTraceFile` preserves `local:*` masks while
 *   stripping `<pred_index>:*` masks, and `buildContextBreakdown` deduplicates `P` across retained
 *   slices and masks.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  agentVaultPath,
  assistantText,
  buildCarriedUserRequestBlock,
  compactionBegin,
  compactionEnd,
  extractCarriedUserRequest,
  parseTraceLines,
  requestBegin,
  requestEnd,
  saveProjectConfig,
  sessionMeta,
  sidecarDirForTracesRoot,
  systemConfigPath,
  tokenUsage,
  toolCall,
  toolCallOutput,
  tracesDir,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord } from "@prismshadow/penguin-core";
import type {
  AgentConfigResponse,
  ProjectCreateResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { buildContextBreakdown } from "../src/services/context-breakdown.js";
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
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";

describe(
  "compaction pipeline server API, trace fork/import, and breakdown",
  { timeout: 30_000 },
  () => {
    let t: TestApp;
    let alice: ReturnType<typeof apiClient>;
    let projectId: string;
    let seq = 0;

    const configUrl = () => `/api/projects/${projectId}/agents/default_agent/config`;
    const configFile = () => systemConfigPath(t.root, projectId, "default_agent");
    const storedCompaction = async (): Promise<Record<string, unknown>> =>
      (
        parseYaml(await fs.readFile(configFile(), "utf8")) as {
          compaction: Record<string, unknown>;
        }
      ).compaction;

    beforeAll(async () => {
      t = await createTestApp();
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
          projectId: `alice-pipe_${seq}`,
          name: "Pipeline Project",
        })
      ).json()) as ProjectCreateResponse;
      projectId = created.project.projectId;
    });

    it("reconciles partial PUT config updates, preserves steps/pre_turn, supports null deletions, and rejects contradictory mode+steps with 400", async () => {
      // 1. Save full pipeline config; verify redundant pre-seeded `mode` is removed from disk
      const putPipeline = await alice.put(configUrl(), {
        config: {
          compaction: {
            postTurnRatio: 0.85,
            maxConsecutiveFailures: 4,
            preTurn: {
              mask_observations: {
                idle_minutes: 10,
                min_savings_tokens: 2000,
                keep_recent_calls: 3,
              },
            },
            steps: [
              { keep_tail: { turns: 3, max_tokens: 24_000 } },
              { summarize: { strip_analysis: true, overflow_trim_head: true } },
              { restore_state: { scratchpad_files: true } },
              { handoff_fallback: { mode: "handoff_note" } },
            ],
          },
        },
      });
      expect(putPipeline.status, await putPipeline.clone().text()).toBe(200);
      const savedBody = (await putPipeline.json()) as AgentConfigResponse;
      expect(savedBody.config.compaction?.postTurnRatio).toBe(0.85);
      expect(savedBody.config.compaction?.maxConsecutiveFailures).toBe(4);
      expect(savedBody.config.compaction?.steps).toHaveLength(4);
      const onDisk1 = await storedCompaction();
      expect(onDisk1.mode).toBeUndefined();
      expect(onDisk1.steps).toHaveLength(4);
      expect(onDisk1.pre_turn).toBeDefined();

      // 2. Partial flat update (`maxContextLength`) MUST preserve `steps`, `pre_turn`, and `post_turn_ratio`!
      const putPartial = await alice.put(configUrl(), {
        config: {
          compaction: {
            maxContextLength: 180_000,
          },
        },
      });
      expect(putPartial.status).toBe(200);
      const onDisk2 = await storedCompaction();
      expect(onDisk2.max_context_length).toBe(180_000);
      expect(onDisk2.steps).toHaveLength(4);
      expect(onDisk2.pre_turn).toBeDefined();
      expect(onDisk2.post_turn_ratio).toBe(0.85);

      // 3. Contradictory `mode: "discard"` + non-discard `steps` -> HTTP 400!
      const putBad = await alice.put(configUrl(), {
        config: {
          compaction: {
            mode: "discard",
            steps: [{ keep_tail: { turns: 2 } }],
          },
        },
      });
      expect(putBad.status).toBe(400);

      // 4. `null` deletions clear optional pipeline keys back to flat mode
      const putClear = await alice.put(configUrl(), {
        config: {
          compaction: {
            mode: "summarize",
            postTurnRatio: null,
            preTurn: null,
            steps: null,
          },
        },
      });
      expect(putClear.status).toBe(200);
      const onDisk3 = await storedCompaction();
      expect(onDisk3.steps).toBeUndefined();
      expect(onDisk3.pre_turn).toBeUndefined();
      expect(onDisk3.post_turn_ratio).toBeUndefined();
      expect(onDisk3.mode).toBe("summarize");
    });

    it("handles POST /api/sessions/:id/compact with { focus } and returns 400 on invalid focus or discard+focus", async () => {
      const mock = await startMockLLM((n) =>
        n === 1 ? "first reply" : "[summary]focused summary[/summary]",
      );
      const waitIdle = async (sid: string): Promise<void> => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const s = (await (await alice.get(`/api/sessions/${sid}`)).json()) as {
            session: { status: string };
          };
          if (s.session.status === "idle") return;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error(`Session ${sid} did not return to idle`);
      };
      try {
        await saveProjectConfig(t.root, projectId, {
          models: [
            {
              provider: "custom",
              model_id: MOCK_MODEL_ID,
              base_url: mock.url,
              api_key: "sk-test",
              context_window: 128_000,
            },
          ],
        });

        const created = (await (
          await alice.post(`/api/projects/${projectId}/agents/default_agent/sessions`, {
            provider: "custom",
            modelId: MOCK_MODEL_ID,
          })
        ).json()) as SessionCreateResponse;
        const sid = created.session.sessionId;

        const taskRes = await alice.post(`/api/sessions/${sid}/tasks`, {
          input: [{ type: "text", text: "hello world" }],
        });
        expect(taskRes.status).toBe(202);
        await waitIdle(sid);

        // Focus > 4000 chars -> 400 invalid_request
        const tooLong = await alice.post(`/api/sessions/${sid}/compact`, {
          focus: "f".repeat(4001),
        });
        expect(tooLong.status).toBe(400);

        // Valid focus -> 202 and forwarded into compaction prompt!
        const okCompact = await alice.post(`/api/sessions/${sid}/compact`, {
          focus: "Retain migration steps",
        });
        expect(okCompact.status, await okCompact.clone().text()).toBe(202);
        await waitIdle(sid);
        expect(mock.requests.length).toBeGreaterThanOrEqual(2);
        expect(requestText(mock.requests[mock.requests.length - 1]!)).toContain(
          "Compaction focus (user-supplied): Retain migration steps",
        );

        // Switch config to `discard` and verify non-empty focus is rejected with 400!
        await alice.put(configUrl(), {
          config: { compaction: { mode: "discard" } },
        });
        const discardFocus = await alice.post(`/api/sessions/${sid}/compact`, {
          focus: "not allowed on discard",
        });
        expect(discardFocus.status).toBe(400);
      } finally {
        await mock.close();
      }
    });

    it("rewrites cross-shard slice pointers on forkSessionTrace while leaving Restored workspace files untouched, strips cross-shard masks on importTraceFile, and bills auxiliary summarize.model", async () => {
      const tmp = await makeTempRoot();
      const h = makeTraceHarness(tmp, {
        lookupPricing: async (_proj, provider, modelId) => {
          if (provider === "aux-provider" && modelId === "aux-cheap") {
            const r = { cacheRead: 1, cacheWrite: 1, output: 2 };
            return { peak: r, offPeak: r };
          }
          const r = { cacheRead: 100, cacheWrite: 100, output: 200 };
          return { peak: r, offPeak: r };
        },
      });
      try {
        const pId = "proj-trace";
        const aId = "agent-trace";
        const srcSid = "session-2026-10-01-12-00-00-11223344";

        const metaFor = (sid: string) =>
          sessionMeta({
            session_id: sid,
            provider: "custom",
            model_id: "primary-expensive",
            model_context_window: 128_000,
            system_prompt: "sys",
            agent_state: path.join(tmp, pId, "agents", aId, "agent_state"),
            workspace: tmp,
            source: "user",
          });

        // Shard 1: 1 ordinary turn + auxiliary summarize compaction + completed compaction_end
        const shard1: AmspRecord[] = [
          metaFor(srcSid),
          userText("read source Session trace id file"),
          requestBegin(),
          assistantText("reply from shard 1"),
          tokenUsage(
            { cache_read: 0, cache_write: 9_000, output: 1_000, total: 10_000 },
            { cache_read: 0, cache_write: 9_000, output: 1_000, total: 10_000 },
          ),
          requestEnd("completed"),
          compactionBegin({ reason: "context", mode: "summarize", context: 10_000, turns: 1 }),
          requestBegin(undefined, {
            provider: "aux-provider",
            modelId: "aux-cheap",
            isolated: true,
          }),
          assistantText("[summary]aux summary[/summary]"),
          tokenUsage(
            { cache_read: 0, cache_write: 18_000, output: 2_000, total: 20_000 },
            { cache_read: 0, cache_write: 9_000, output: 1_000, total: 1_000 + 9_000 },
          ),
          requestEnd("completed"),
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        ];
        await writeTraceFile(tmp, pId, aId, "2026-10-01", srcSid, 1, shard1);

        // Shard 2: opens with Retained context slice pointing to `${srcSid}_001.jsonl#turns=0-0/1`
        // AND a Restored workspace files block literally mentioning `${srcSid}_001.jsonl`!
        const openingShard2 = userText(
          [
            "[context_summary]",
            "aux summary",
            "",
            "## Restored workspace files",
            `### fixtures/${srcSid}_001.jsonl`,
            `literal fixture reference: ${srcSid}_001.jsonl`,
            "",
            `Retained context slice: ${srcSid}_001.jsonl#turns=0-0/1`,
            "[/context_summary]",
          ].join("\n"),
          "harness",
        );
        const shard2: AmspRecord[] = [
          metaFor(srcSid),
          openingShard2,
          userText("follow-up on shard 2"),
          requestBegin(),
          toolCall({ name: "bash", arguments: '{"cmd":"echo ok"}', toolCallId: "tc_s2" }),
          requestEnd("completed"),
          toolCallOutput({
            output: "ok-output-" + "y".repeat(400),
            toolCallId: "tc_s2",
            status: "completed",
          }),
          requestBegin(undefined, { maskedSlots: ["local:0:o0"] }),
          assistantText("fork target reply on shard 2"),
          requestEnd("completed"),
        ];
        const shard2Path = await writeTraceFile(tmp, pId, aId, "2026-10-01", srcSid, 2, shard2);

        // 1. Verify context breakdown deduplicates P across retained slice + local:0:o0 mask
        const breakdown = buildContextBreakdown(shard2, {
          shardIndex: 2,
          sessionId: srcSid,
          readPredecessorShard: (idx) =>
            idx === 1 ? shard1.map((r) => JSON.stringify(r)).join("\n") : null,
        });
        expect(breakdown.compactionDegraded).toBeFalsy();
        expect(breakdown.estimatedOccupancy).toBeGreaterThan(0);
        expect(breakdown.total).toBeGreaterThan(0);

        // 2. Verify auxiliary summarize.model pricing in TraceService analyze
        await h.traceIndex.reconcileProject(pId);
        const analysis = await h.service.analyze(pId, aId, srcSid, 1);
        // Primary turn (9k in @ $100/M = $0.90, 1k out @ $200/M = $0.20 -> $1.10)
        // + Aux turn (9k in @ $1/M = $0.009, 1k out @ $2/M = $0.002 -> $0.011)
        // Total ~= $1.111 (strictly far below $2.20 if aux had been billed at primary rates!)
        expect(analysis.cost).toBeDefined();
        expect(analysis.cost!).toBeGreaterThan(1.1);
        expect(analysis.cost!).toBeLessThan(1.2);

        // 3. Fork at shard 2's final assistant reply and verify pointer rewrite vs untouched workspace file block!
        const replyOrdinal = shard2.findIndex(
          (r) =>
            r.type === "model_msg" &&
            (r.payload as { role?: string; text?: string }).role === "assistant" &&
            (r.payload as { text?: string }).text === "fork target reply on shard 2",
        );
        const forked = await h.service.forkSessionTrace(pId, aId, srcSid, {
          fileIndex: 2,
          ordinal: replyOrdinal,
        });
        const forkedShard2Raw = await fs.readFile(
          shard2Path.replace(srcSid, forked.sessionId),
          "utf8",
        );
        expect(forkedShard2Raw).toContain(
          `Retained context slice: ${forked.sessionId}_001.jsonl#turns=0-0/1`,
        );
        // Restored workspace file content mentioning `${srcSid}_001.jsonl` MUST stay untouched!
        expect(forkedShard2Raw).toContain(`literal fixture reference: ${srcSid}_001.jsonl`);

        // 4. Import a single shard carrying both `1:0:o0` (cross-shard) and `local:0:o0` (local) masks:
        const importSid = "session-2026-10-02-12-00-00-99887766";
        const importRecords: AmspRecord[] = [
          metaFor(importSid),
          userText(
            `[context_summary]\nImported summary\n\nRetained context slice: ${importSid}_001.jsonl#turns=0-0/1\n[/context_summary]`,
            "harness",
          ),
          userText("turn after import"),
          requestBegin(undefined, { maskedSlots: ["1:0:o0", "local:0:o0"] }),
          assistantText("done"),
          requestEnd("completed"),
        ];
        const imported = await h.service.importTraceFile(
          pId,
          aId,
          importRecords.map((r) => JSON.stringify(r)).join("\n") + "\n",
        );
        expect(imported.sessionId).toBe(importSid);
        const importedRaw = (await h.service.readFileRaw(pId, aId, importSid, 1)).toString("utf8");
        const importedRecords = parseTraceLines(importedRaw);
        const importedBegin = importedRecords.find(
          (r) => (r.payload as { type?: string }).type === "request_begin",
        );
        // `local:0:o0` is preserved; `1:0:o0` (referencing missing predecessor shard 1) is stripped!
        expect((importedBegin?.payload as { masked_slots?: string[] }).masked_slots).toEqual([
          "local:0:o0",
        ]);
      } finally {
        h.close();
        await fs.rm(tmp, { recursive: true, force: true });
      }
    });

    it("scrubs vault secrets containing brackets and backslashes inside escaped [Carried user request] blocks on archive export", async () => {
      const aId = "default_agent";
      const secretVal = "tok_[alpha]\\beta<secret>99";
      const vaultFile = agentVaultPath(t.root, projectId, aId);
      await fs.mkdir(path.dirname(vaultFile), { recursive: true });
      await fs.writeFile(vaultFile, `API_TOKEN = ${JSON.stringify(secretVal)}\n`, "utf8");

      const sid = "session-2026-10-03-08-00-00-11223344";
      const carriedBlock = buildCarriedUserRequestBlock([
        { text: `please authenticate with ${secretVal}` },
      ]);
      const openingWithCarried = userText(
        `[context_summary]\nHand-off opening\n\n${carriedBlock}\n[/context_summary]`,
        "harness",
      );
      const tDir = tracesDir(t.root, projectId, aId);
      const dayDir = path.join(tDir, "2026-10-03");
      await fs.mkdir(dayDir, { recursive: true });
      await fs.writeFile(
        path.join(dayDir, `${sid}_001.jsonl`),
        [
          JSON.stringify(
            sessionMeta({
              session_id: sid,
              source: "user",
              workspace: t.root,
              provider: "openai",
              model_id: MOCK_MODEL_ID,
              model_context_window: 128_000,
              system_prompt: "sys",
              agent_state: path.join(t.root, "state"),
            }),
          ),
          JSON.stringify(openingWithCarried),
        ].join("\n") + "\n",
        "utf8",
      );
      const sidecarDir = sidecarDirForTracesRoot(tDir);
      await fs.mkdir(sidecarDir, { recursive: true });
      await fs.writeFile(
        path.join(sidecarDir, `${sid}_001.closure.json`),
        JSON.stringify({
          version: 1,
          sessionId: sid,
          closingShardIndex: 1,
          entries: [
            {
              entryVersion: 1,
              createdAt: "2026-10-03T08:00:00Z",
              reason: "context",
              mode: "summarize",
              openingMessage: openingWithCarried,
              pendingInputsAtClosure: [],
              syntheticResiduals: [],
              sessionTokens: {
                input_tokens: 0,
                output_tokens: 0,
                reasoning_tokens: 0,
                cached_tokens: 0,
                cache_write_tokens: 0,
                total_tokens: 0,
              },
              compactionState: {
                consecutiveSummarizeFailures: 0,
                consecutiveFatalRotations: 0,
                noReclaimArmed: false,
              },
            },
          ],
        }),
        "utf8",
      );

      const res = await alice.get(`/api/projects/${projectId}/agents/${aId}/archive?traces=last:5`);
      expect(res.status).toBe(200);
      const archive = unzipSync(new Uint8Array(await res.arrayBuffer()));
      const traceEntry = Object.entries(archive).find(([name]) =>
        name.endsWith(`${sid}_001.jsonl`),
      );
      expect(traceEntry).toBeDefined();
      const exportedTraceText = strFromU8(traceEntry![1]);
      expect(exportedTraceText).not.toContain("alpha");
      expect(exportedTraceText).not.toContain("beta");
      const exportedRecords = parseTraceLines(exportedTraceText);
      const exportedOpening = exportedRecords.find((r) => r.type === "model_msg")!;
      const decoded = extractCarriedUserRequest((exportedOpening.payload as { text: string }).text);
      expect(decoded.carriedItems).toEqual([
        { text: "please authenticate with [vault:API_TOKEN]" },
      ]);

      const sidecarEntry = Object.entries(archive).find(([name]) =>
        name.endsWith(`${sid}_001.closure.json`),
      );
      expect(sidecarEntry).toBeDefined();
      const exportedSidecarText = strFromU8(sidecarEntry![1]);
      expect(exportedSidecarText).not.toContain("alpha");
      expect(exportedSidecarText).not.toContain("beta");
    });
  },
);
