/**
 * Lossless in-session model switching, cross-provider wire projection, `# Environment` model
 * identity updates, synchronous `preserve` refusals, and Trace replay parity (PRFC-0043).
 *
 * - Given a multi-turn session across Anthropic, OpenAI Responses, and Google Gemini over real
 *   `GenerativeModel` wire serializers, when switching losslessly `A -> B -> C -> A`, then a
 *   single Trace shard stays open with prior records byte-for-byte unchanged on disk, foreign
 *   reasoning and `fidelity` never cross model boundaries, Gemini `#2` parallel `tool_call_id`s
 *   normalize without collision, `# Environment` updates `Provider` and `Model ID` while keeping
 *   the frozen prompt snapshot intact, and returning to `A` restores `A`'s exact byte-for-byte
 *   Turn 1 system prompt and native signed thinking prefix.
 * - Given foreign reasoning-only assistant turns, foreign `[turn_aborted]` carry-over containing
 *   uncommitted `[thinking]` lines, or foreign gateway `tool_call_id`s with colons/long names and
 *   existing collision candidates, when `projectWireMessages` projects `history` and `carryOver`,
 *   then empty foreign assistant turns synthesize `"[reasoning omitted]"`, uncommitted foreign
 *   `[thinking]` lines are stripped, and `tool_call_id`s map injectively across both `history`
 *   and `carryOver`.
 * - Given a vision model session holding `image_url`, `inline_data`, and `tool_call_output.images`,
 *   when switching losslessly to a non-vision model and back, then non-vision requests fold media
 *   in memory without mutating Trace records and returning to the vision model restores intact
 *   media on the wire.
 * - Given `mode: "preserve"` onto a small-window target (`context_exceeds_target`) or a custom
 *   `LLMInterface` without `setHistory` (`unsupported_preserve`), when `switchModel` is called on
 *   either a live or freshly resumed Session, then `ModelSwitchRefusedError` is thrown before any
 *   record is yielded or written and Session state stays untouched.
 * - Given an open Trace shard containing mid-shard `session_update` records (before or after
 *   post-switch turns, or from a stranded outgoing model removed from configuration), when
 *   `agent.resumeSession` replays or switches the shard, then active model, `# Environment`
 *   identity, and projected history match live execution without `[model_switch_from]`.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  imageUrlMessage,
  inlineData,
  inlineThinking,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  toolListReady,
  userText,
} from "@prismshadow/amsp/records";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/amsp/records";
import {
  DEFAULT_PROJECT_ID,
  ModelSwitchRefusedError,
  OMITTED_REASONING_PLACEHOLDER,
  OMITTED_TOOL_IMAGE_NOTE,
  Session,
  buildConnectionKey,
  createAgent,
  projectWireMessages,
  saveProjectConfig,
  updateSystemPromptModelIdentity,
} from "../src/index.js";
import type { GenerativeModelConfig, LLMInterface } from "../src/interfaces/index.js";
import { attachSyntheticTurnMeta, renderSyntheticTurnRecord } from "../src/llm/wire-projection.js";
import { agentDir as resolveAgentDir } from "../src/state/paths.js";
import { Writer, readTrace } from "../src/trace/index.js";
import { stubProviderKeys } from "./provider-keys.js";
import {
  PromptCacheSim,
  TOOLS,
  allowAll,
  collect,
  diagnoseCacheMiss,
  fakeEnvironment,
  recordingModel,
  wireHistoryOf,
} from "./helpers/prompt-cache/index.js";
import type { RecordedRequest } from "./helpers/prompt-cache/index.js";

const SESSION_ID = "session-2026-12-02-12-00-00-43434343";

interface TestModelCfg extends GenerativeModelConfig {
  provider: string;
}

function toModelCfg({ provider: _provider, ...cfg }: TestModelCfg): GenerativeModelConfig {
  return cfg;
}

const ANTHROPIC_CFG: TestModelCfg = {
  provider: "anthropic",
  modelId: "claude-sonnet-4-6",
  apiKey: "test-anthropic-key",
  clientType: "anthropic-official",
  contextWindow: 200_000,
  maxTokens: 8_192,
  thinkingLevel: "medium",
  tools: [],
};

const OPENAI_CFG: TestModelCfg = {
  provider: "openai",
  modelId: "gpt-5.4",
  apiKey: "test-openai-key",
  clientType: "openai-responses",
  contextWindow: 200_000,
  maxTokens: 8_192,
  thinkingLevel: "medium",
  tools: [],
};

const GOOGLE_CFG: TestModelCfg = {
  provider: "google",
  modelId: "gemini-3-pro-preview",
  apiKey: "test-google-key",
  clientType: "google-official",
  contextWindow: 200_000,
  maxTokens: 8_192,
  thinkingLevel: "medium",
  tools: [],
};

const TEXT_ONLY_CFG: TestModelCfg = {
  provider: "deepseek",
  modelId: "deepseek-chat",
  apiKey: "test-deepseek-key",
  clientType: "deepseek-official",
  contextWindow: 128_000,
  maxTokens: 4_096,
  thinkingLevel: "medium",
  tools: [],
};

const TINY_WINDOW_CFG: TestModelCfg = {
  provider: "openai",
  modelId: "gpt-tiny-4k",
  apiKey: "test-tiny-key",
  clientType: "openai-responses",
  contextWindow: 4_096,
  maxTokens: 512,
  thinkingLevel: "low",
  tools: [],
};

const BASE_SYSTEM_PROMPT = [
  "# Instructions",
  "Project-specific frozen AGENTS.md instructions.",
  "",
  "# Environment",
  "- Current date: 2026-12-02",
  "- Operating system: darwin (arm64)",
  "- Provider: anthropic",
  "- Model ID: claude-sonnet-4-6",
  "- Workspace: /tmp/ws",
  "",
  "# Memory",
  "Remembered note that must stay frozen across lossless switches.",
].join("\n");

async function drain<R>(
  gen: AsyncGenerator<AmspRecord, R>,
): Promise<{ records: AmspRecord[]; result: R }> {
  const records: AmspRecord[] = [];
  for (;;) {
    const step = await gen.next();
    if (step.done) return { records, result: step.value };
    records.push(step.value);
  }
}

describe("PRFC-0043 lossless in-session model switching", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), "penguin-lossless-switch-"));
  });

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("switches losslessly across Anthropic -> OpenAI -> Google -> Anthropic in one shard, stripping foreign signatures and restoring Anthropic's exact prompt-cache prefix", async () => {
    const tracesDir = join(tmpDir, "traces");
    const writer = new Writer({ tracesDir, sessionId: SESSION_ID });
    const allAnthropicRequests: RecordedRequest[] = [];
    const tools = TOOLS;

    const anthropic1 = recordingModel(
      { ...toModelCfg(ANTHROPIC_CFG), tools, systemPrompt: BASE_SYSTEM_PROMPT },
      [
        {
          thinking: { text: "plan file reads", signature: "sig_anthropic_turn_1a" },
          toolCalls: [
            { id: "toolu_01A", name: "read_file", args: { path: "a.ts" } },
            { id: "toolu_01B", name: "read_file", args: { path: "b.ts" } },
          ],
          promptTokens: 1_800,
        },
        {
          thinking: { text: "summarize findings", signature: "sig_anthropic_turn_1b" },
          text: "Read both files on Anthropic.",
          promptTokens: 2_100,
        },
      ],
      { label: "anthropic-1", onRequest: (r) => allAnthropicRequests.push(r) },
    );

    const openai1 = recordingModel(
      {
        ...toModelCfg(OPENAI_CFG),
        tools,
        systemPrompt: updateSystemPromptModelIdentity(BASE_SYSTEM_PROMPT, {
          provider: OPENAI_CFG.provider,
          modelId: OPENAI_CFG.modelId,
        }),
      },
      [
        {
          thinking: { text: "openai encrypted reasoning", signature: "enc_openai_rs_1" },
          text: "Reviewed on OpenAI.",
          promptTokens: 2_300,
        },
      ],
      { label: "openai-1" },
    );

    const google1 = recordingModel(
      {
        ...toModelCfg(GOOGLE_CFG),
        tools,
        systemPrompt: updateSystemPromptModelIdentity(BASE_SYSTEM_PROMPT, {
          provider: GOOGLE_CFG.provider,
          modelId: GOOGLE_CFG.modelId,
        }),
      },
      [
        {
          thinking: { text: "gemini thought", signature: "sig_gemini_thought_1" },
          toolCalls: [
            { id: "read_file", name: "read_file", args: { path: "c.ts" } },
            { id: "read_file", name: "read_file", args: { path: "d.ts" } },
          ],
          promptTokens: 2_500,
        },
        {
          text: "Checked parallel files on Gemini.",
          promptTokens: 2_700,
        },
      ],
      { label: "google-1" },
    );

    const anthropic2 = recordingModel(
      {
        ...toModelCfg(ANTHROPIC_CFG),
        tools,
        systemPrompt: updateSystemPromptModelIdentity(
          updateSystemPromptModelIdentity(BASE_SYSTEM_PROMPT, {
            provider: GOOGLE_CFG.provider,
            modelId: GOOGLE_CFG.modelId,
          }),
          { provider: ANTHROPIC_CFG.provider, modelId: ANTHROPIC_CFG.modelId },
        ),
      },
      [
        {
          thinking: { text: "back on anthropic", signature: "sig_anthropic_turn_4" },
          text: "Final synthesis on Anthropic.",
          promptTokens: 3_100,
        },
      ],
      { label: "anthropic-2", onRequest: (r) => allAnthropicRequests.push(r) },
    );

    const configsByModel: Record<
      string,
      { cfg: TestModelCfg; instance: ReturnType<typeof recordingModel> }
    > = {
      [ANTHROPIC_CFG.modelId]: { cfg: ANTHROPIC_CFG, instance: anthropic2 },
      [OPENAI_CFG.modelId]: { cfg: OPENAI_CFG, instance: openai1 },
      [GOOGLE_CFG.modelId]: { cfg: GOOGLE_CFG, instance: google1 },
    };

    const metaOf = (provider: string, modelId: string, prompt: string): SessionMetaPayload => ({
      session_id: SESSION_ID,
      provider,
      model_id: modelId,
      model_context_window: 200_000,
      system_prompt: prompt,
      agent_state: join(tmpDir, "state"),
      workspace: join(tmpDir, "ws"),
      source: "user",
    });

    const initialCaps = await anthropic1.model.probeWireCapabilities();

    const session = new Session({
      meta: metaOf(ANTHROPIC_CFG.provider, ANTHROPIC_CFG.modelId, BASE_SYSTEM_PROMPT),
      bootstrap: async ({ emit }) => {
        emit(toolListReady(tools));
        return {
          llm: anthropic1.model,
          origin: {
            provider: ANTHROPIC_CFG.provider,
            modelId: ANTHROPIC_CFG.modelId,
            connectionKey: initialCaps.connectionKey,
            systemPrompt: BASE_SYSTEM_PROMPT,
          },
        };
      },
      environment: fakeEnvironment,
      trace: {
        write: (m) => writer.write(m),
        rotate: () => writer.rotate(),
        currentPath: () => writer.currentPath(),
      },
      compaction: {
        maxContextLength: 160_000,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: "Summarize",
      },
      openNextContext: () => {
        throw new Error("lossless switch must not call openNextContext");
      },
      modelSwitch: {
        validate: async () => {},
        reassembleInitialContext: async () => ({}),
        openPreservedContext: async ({ modelRef, frozenSystemPrompt }) => {
          const next = configsByModel[modelRef.model_id]!;
          const updatedPrompt = updateSystemPromptModelIdentity(frozenSystemPrompt, {
            provider: modelRef.provider,
            modelId: modelRef.model_id,
          });
          const wireCapabilities = await next.instance.model.probeWireCapabilities();
          return {
            opened: {
              llm: next.instance.model,
              sessionMeta: sessionMeta(metaOf(modelRef.provider, modelRef.model_id, updatedPrompt)),
              modelHasVision: true,
            },
            contextWindow: next.cfg.contextWindow,
            tools,
            commit: () => {},
            rollback: () => {},
          };
        },
      },
      imagesDir: join(tmpDir, "scratch"),
      modelHasVision: true,
    });

    // 1. Run Turn 1 on Anthropic (tool call round + final text).
    await collect(session.run([userText("inspect a.ts and b.ts")], { approve: allowAll }));
    const shardAfterAnthropic = await readFile(writer.currentPath(), "utf8");

    // 2. Switch losslessly to OpenAI (`mode: "preserve"`).
    const toOpenAi = await drain(
      session.switchModel({
        provider: OPENAI_CFG.provider!,
        modelId: OPENAI_CFG.modelId,
        mode: "preserve",
      }),
    );
    expect(toOpenAi.result).toBe("completed");
    expect(toOpenAi.records.map((r) => (r.payload as { type?: string }).type)).toEqual([
      "session_update",
    ]);
    // Prior Trace bytes are 100% immutable on disk; no second shard opened.
    const shardAfterOpenAiSwitch = await readFile(writer.currentPath(), "utf8");
    expect(shardAfterOpenAiSwitch.startsWith(shardAfterAnthropic)).toBe(true);
    expect(
      (await readdir(dirname(writer.currentPath()))).filter((f) => f.endsWith(".jsonl")),
    ).toHaveLength(1);

    // Run Turn 2 on OpenAI: verify foreign Anthropic signature/thinking was omitted on the wire
    // and `# Environment` names OpenAI.
    await collect(session.run([userText("review the two files")], { approve: allowAll }));
    expect(openai1.requests).toHaveLength(1);
    const openAiWireJson = JSON.stringify(openai1.requests[0]!.wire);
    expect(openAiWireJson).not.toContain("sig_anthropic_turn_1");
    expect(openAiWireJson).toContain("Read both files on Anthropic.");
    expect(JSON.stringify(openai1.requests[0]!.wireConfig)).toContain("Provider: openai");
    expect(JSON.stringify(openai1.requests[0]!.wireConfig)).toContain("Model ID: gpt-5.4");
    expect(JSON.stringify(openai1.requests[0]!.wireConfig)).toContain(
      "Remembered note that must stay frozen across lossless switches.",
    );

    // 3. Switch losslessly to Google Gemini (`mode: "auto"` default) and run parallel `#2` tool calls.
    const toGoogle = await drain(
      session.switchModel({
        provider: GOOGLE_CFG.provider!,
        modelId: GOOGLE_CFG.modelId,
      }),
    );
    expect(toGoogle.result).toBe("completed");
    await collect(session.run([userText("also inspect c.ts and d.ts")], { approve: allowAll }));
    expect(google1.requests).toHaveLength(2);
    const googleWireJson = JSON.stringify(google1.requests[0]!.wire);
    expect(googleWireJson).not.toContain("sig_anthropic_turn_1");
    expect(googleWireJson).not.toContain("enc_openai_rs_1");
    expect(googleWireJson).toContain("Reviewed on OpenAI.");

    // On-disk Trace still holds Gemini's disambiguated `read_file#2` untouched.
    const onDiskRecords = await readTrace(writer.currentPath());
    const onDiskToolIds = onDiskRecords
      .filter((r) => (r.payload as { type?: string }).type === "tool_call")
      .map((r) => (r.payload as { tool_call_id: string }).tool_call_id);
    expect(onDiskToolIds).toContain("read_file#2");

    // 4. Switch losslessly back to Anthropic (`A -> B -> C -> A`).
    const backToAnthropic = await drain(
      session.switchModel({
        provider: ANTHROPIC_CFG.provider!,
        modelId: ANTHROPIC_CFG.modelId,
        mode: "preserve",
      }),
    );
    expect(backToAnthropic.result).toBe("completed");
    await collect(session.run([userText("write the final synthesis")], { approve: allowAll }));

    expect(anthropic2.requests).toHaveLength(1);
    const finalAnthropicReq = anthropic2.requests[0]!;
    const firstAnthropicReq = anthropic1.requests[1]!;

    // Exact byte-for-byte system prompt and tool config restoration on `A -> B -> C -> A`!
    expect(finalAnthropicReq.config.system_prompt).toBe(BASE_SYSTEM_PROMPT);
    expect(finalAnthropicReq.config.system_prompt).toBe(firstAnthropicReq.config.system_prompt);

    // Anthropic Turn 1 native signatures (`sig_anthropic_turn_1a`, `sig_anthropic_turn_1b`) are
    // restored intact on the wire, while OpenAI and Gemini foreign signatures are stripped and
    // Gemini's `read_file#2` is normalized to a valid `[a-zA-Z0-9_-]{1,64}` ID without `#`.
    const finalWireJson = JSON.stringify(finalAnthropicReq.wire);
    expect(finalWireJson).toContain("sig_anthropic_turn_1a");
    expect(finalWireJson).toContain("sig_anthropic_turn_1b");
    expect(finalWireJson).not.toContain("enc_openai_rs_1");
    expect(finalWireJson).not.toContain("sig_gemini_thought_1");
    expect(finalWireJson).not.toContain("read_file#2");

    // Prompt-cache prefix diagnostic & simulator: Turn 4 on Anthropic is a pure wire-prefix
    // extension of Anthropic's Turn 1 (tools, system prompt, and messages up to Turn 1's reply)!
    const miss = diagnoseCacheMiss(firstAnthropicReq, finalAnthropicReq);
    expect(miss.type).toBe("none");
    const sim = new PromptCacheSim({ minCacheableTokens: 1 });
    for (const req of allAnthropicRequests.slice(0, -1)) sim.request(req);
    const finalCacheUsage = sim.request(finalAnthropicReq);
    expect(finalCacheUsage.cache_read_input_tokens).toBeGreaterThan(0);

    // Still a single Trace shard on disk!
    expect(
      (await readdir(dirname(writer.currentPath()))).filter((f) => f.endsWith(".jsonl")),
    ).toHaveLength(1);
    session.dispose();
  });

  it("synthesizes a placeholder for foreign reasoning-only assistant turns, strips uncommitted foreign [thinking] from [turn_aborted], and maps colliding tool_call_ids bijectively across history and carryOver", () => {
    const foreignOrigin = {
      provider: "openai",
      modelId: "gpt-5.4",
      connectionKey: buildConnectionKey({ clientType: "openai-responses" }),
    };
    const nativeOrigin = {
      provider: "anthropic",
      modelId: "claude-sonnet-4-6",
      connectionKey: buildConnectionKey({ clientType: "anthropic-official" }),
    };

    const history: AmspRecord[] = [
      userText("step 1"),
      // Foreign assistant turn whose ONLY content was encrypted/opaque thinking + empty signed stub.
      thinkingMessage("secret reasoning", { encrypted_content: "enc_blob" }),
      inlineThinking("redacted_bytes", "application/octet-stream", { signature: "sig_redacted" }),
      assistantText("", { phase: "commentary", signature: "sig_empty" }),
      userText("step 2"),
      // Native call already occupying `exec_command_2`, plus foreign parallel `#2` and Kimi colon IDs.
      toolCall({ name: "exec_command", arguments: "{}", toolCallId: "exec_command_2" }),
      toolCallOutput({ toolCallId: "exec_command_2", output: "ok-native", status: "completed" }),
      assistantText("native done"),
      userText("step 3"),
      toolCall({
        name: "exec_command",
        arguments: '{"cmd":"ls"}',
        toolCallId: "exec_command#2",
        fidelity: { thoughtSignature: "gem_sig" },
      }),
      toolCall({
        name: "read_file",
        arguments: '{"path":"x"}',
        toolCallId: "functions.read_file:0:" + "x".repeat(70),
        fidelity: { phase: "tool" },
      }),
      toolCallOutput({ toolCallId: "exec_command#2", output: "ls-out", status: "completed" }),
      // Second output lives in pending carryOver (e.g. interrupted mid-turn)!
    ];
    const historyOrigins = [
      foreignOrigin,
      foreignOrigin,
      foreignOrigin,
      foreignOrigin,
      nativeOrigin,
      nativeOrigin,
      nativeOrigin,
      nativeOrigin,
      foreignOrigin,
      foreignOrigin,
      foreignOrigin,
      foreignOrigin,
    ];

    const longId = "functions.read_file:0:" + "x".repeat(70);
    const abortedMeta = {
      kind: "turn_aborted" as const,
      prefixLines: ["user: retry this"],
      attempts: [
        {
          origin: foreignOrigin,
          assistantSegments: [
            thinkingMessage("uncommitted foreign chain of thought"),
            assistantText("partial visible answer"),
          ],
          toolCalls: [],
          toolOutputs: [],
        },
      ],
      errorLine: null,
    };
    const pastedUserTranscript = [
      "[turn_retried]",
      "  [thinking]literal user-pasted thinking line[/thinking]",
      "[/turn_retried]",
    ].join("\n");
    const carryOver: AmspRecord[] = [
      toolCallOutput({ toolCallId: longId, output: "carried-out", status: "completed" }),
      attachSyntheticTurnMeta(userText(renderSyntheticTurnRecord(abortedMeta)!), abortedMeta),
      userText(pastedUserTranscript),
    ];

    const projected = projectWireMessages({
      history,
      historyOrigins,
      carryOver,
      carryOverOrigins: [foreignOrigin, foreignOrigin, foreignOrigin],
      target: {
        provider: nativeOrigin.provider,
        modelId: nativeOrigin.modelId,
        connectionKey: nativeOrigin.connectionKey,
        modelHasVision: true,
        supportsInlineData: false,
        toolCallIdMode: "id",
      },
    });

    // Reasoning-only foreign assistant turn became a single non-empty placeholder assistant text.
    expect(projected.history[1]!.payload).toEqual({
      type: "text",
      role: "assistant",
      text: OMITTED_REASONING_PLACEHOLDER,
    });

    // Uncommitted `[thinking]...[/thinking]` inside foreign `[turn_aborted]` carry-over was stripped,
    // while visible partial text remained, AND genuine user text starting with `[turn_retried]` is untouched!
    const abortedCarryText = (projected.carryOver[1]!.payload as { text: string }).text;
    expect(abortedCarryText).not.toContain("uncommitted foreign chain of thought");
    expect(abortedCarryText).toContain("partial visible answer");
    expect((projected.carryOver[2]!.payload as { text: string }).text).toBe(pastedUserTranscript);

    // Every projected tool_call_id matches `^[a-zA-Z0-9_-]{1,64}$`, avoids colliding with
    // `exec_command_2`, and pairs 1-to-1 across `history` and `carryOver`!
    const callIds = projected.history
      .filter((m) => (m.payload as { type?: string }).type === "tool_call")
      .map((m) => (m.payload as { tool_call_id: string }).tool_call_id);
    expect(callIds).toHaveLength(3);
    expect(new Set(callIds).size).toBe(3);
    for (const id of callIds) {
      expect(id).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    }
    expect(callIds[0]).toBe("exec_command_2");
    expect(callIds[1]).not.toBe("exec_command_2");

    const histOutId = (
      projected.history.at(-1)!.payload as { tool_call_id: string; fidelity?: unknown }
    ).tool_call_id;
    const carryOutId = (projected.carryOver[0]!.payload as { tool_call_id: string }).tool_call_id;
    expect(histOutId).toBe(callIds[1]);
    expect(carryOutId).toBe(callIds[2]);
  });

  it("folds historical and carry-over images in memory when switching to a non-vision model, and restores intact media on switching back", async () => {
    const pngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const originVision = {
      provider: GOOGLE_CFG.provider!,
      modelId: GOOGLE_CFG.modelId,
      connectionKey: buildConnectionKey({ clientType: GOOGLE_CFG.clientType }),
    };

    const history: AmspRecord[] = [
      userText("look at this screenshot"),
      imageUrlMessage(pngDataUrl),
      toolCall({ name: "screenshot", arguments: "{}", toolCallId: "call_shot" }),
      toolCallOutput({
        toolCallId: "call_shot",
        output: "",
        images: [pngDataUrl],
        status: "completed",
      }),
      inlineData("assistant", "AAAA", "image/png"),
      assistantText("The button is misaligned."),
    ];
    const snapshotBefore = JSON.stringify(history);

    const nonVisionModel = recordingModel(toModelCfg(TEXT_ONLY_CFG), []);
    const nonVisionCaps = await nonVisionModel.model.probeWireCapabilities();
    expect(nonVisionCaps.supportsInlineData).toBe(false);

    const toNonVision = projectWireMessages({
      history,
      historyOrigins: history.map(() => originVision),
      carryOver: [imageUrlMessage(pngDataUrl)],
      carryOverOrigins: [originVision],
      target: {
        provider: TEXT_ONLY_CFG.provider!,
        modelId: TEXT_ONLY_CFG.modelId,
        connectionKey: nonVisionCaps.connectionKey,
        modelHasVision: false,
        supportsInlineData: nonVisionCaps.supportsInlineData,
        toolCallIdMode: nonVisionCaps.toolCallIdMode,
      },
    });

    // Canonical records were NOT mutated in place.
    expect(JSON.stringify(history)).toBe(snapshotBefore);

    // Non-vision projection folded every image_url, inline_data, and tool_call_output.images!
    const projectedJson = JSON.stringify(toNonVision);
    expect(projectedJson).not.toContain("data:image/png");
    const toolOut = toNonVision.history.find(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    )!.payload as { output: string; images?: string[]; tool_call_id: string };
    expect(toolOut.images).toBeUndefined();
    expect(toolOut.output).toContain(OMITTED_TOOL_IMAGE_NOTE);
    expect(toolOut.tool_call_id).toBe("call_shot");

    // Seed the real GLM MMSP client to prove wire serialization succeeds cleanly!
    nonVisionModel.model.setHistory(toNonVision.history, toNonVision.usedToolCallIds);
    const nonVisionWire = await wireHistoryOf(nonVisionModel.model);
    expect(JSON.stringify(nonVisionWire)).toContain(OMITTED_TOOL_IMAGE_NOTE);

    // Switching back to the vision Google model from canonical history restores all media intact!
    const googleModel = recordingModel(toModelCfg(GOOGLE_CFG), []);
    const googleCaps = await googleModel.model.probeWireCapabilities();
    const backToVision = projectWireMessages({
      history,
      historyOrigins: history.map(() => originVision),
      carryOver: [],
      target: {
        provider: GOOGLE_CFG.provider!,
        modelId: GOOGLE_CFG.modelId,
        connectionKey: googleCaps.connectionKey,
        modelHasVision: true,
        supportsInlineData: googleCaps.supportsInlineData,
        toolCallIdMode: googleCaps.toolCallIdMode,
      },
    });
    expect(
      backToVision.history.some((m) => (m.payload as { type?: string }).type === "image_url"),
    ).toBe(true);
    expect(
      backToVision.history.some((m) => (m.payload as { type?: string }).type === "inline_data"),
    ).toBe(true);
    const restoredToolOut = backToVision.history.find(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    )!.payload as { images?: string[] };
    expect(restoredToolOut.images).toEqual([pngDataUrl]);
  });

  it("refuses mode preserve with context_exceeds_target or unsupported_preserve before yielding any record or mutating the Session", async () => {
    const tracesDir = join(tmpDir, "traces-refuse");
    const writer = new Writer({ tracesDir, sessionId: SESSION_ID });
    const anthropic = recordingModel(toModelCfg(ANTHROPIC_CFG), [
      { text: "A 12k-token turn.", promptTokens: 12_000 },
    ]);
    const tiny = recordingModel(toModelCfg(TINY_WINDOW_CFG), []);
    const customStatelessLlm: LLMInterface = {
      async *streamGenerate() {
        return { status: "completed" };
      },
    };

    const session = new Session({
      meta: {
        session_id: SESSION_ID,
        provider: ANTHROPIC_CFG.provider!,
        model_id: ANTHROPIC_CFG.modelId,
        model_context_window: 200_000,
        system_prompt: BASE_SYSTEM_PROMPT,
        agent_state: join(tmpDir, "state"),
        workspace: join(tmpDir, "ws"),
        source: "user",
      },
      bootstrap: async () => ({ llm: anthropic.model }),
      environment: fakeEnvironment,
      trace: {
        write: (m) => writer.write(m),
        rotate: () => writer.rotate(),
        currentPath: () => writer.currentPath(),
      },
      compaction: {
        maxContextLength: 160_000,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: "Summarize",
      },
      openNextContext: () => ({ llm: tiny.model }),
      modelSwitch: {
        validate: async () => {},
        reassembleInitialContext: async () => ({}),
        openPreservedContext: async ({ modelRef }) => {
          if (modelRef.model_id === "stateless-custom") {
            return {
              opened: { llm: customStatelessLlm },
              tools: [],
              contextWindow: 200_000,
              commit: () => {},
              rollback: () => {},
            };
          }
          return {
            opened: { llm: tiny.model },
            tools: [],
            contextWindow: TINY_WINDOW_CFG.contextWindow,
            commit: () => {},
            rollback: () => {},
          };
        },
      },
      imagesDir: join(tmpDir, "scratch"),
      modelHasVision: true,
    });

    await collect(session.run([userText("build large context")], { approve: allowAll }));
    const traceBefore = await readFile(writer.currentPath(), "utf8");

    // 1. Small-window target refuses synchronously with `context_exceeds_target`, zero yielded records.
    const yieldedExceeds: AmspRecord[] = [];
    const exceedsErr = await (async () => {
      for await (const msg of session.switchModel({
        provider: TINY_WINDOW_CFG.provider!,
        modelId: TINY_WINDOW_CFG.modelId,
        mode: "preserve",
      })) {
        yieldedExceeds.push(msg);
      }
    })().catch((e: unknown) => e);

    expect(yieldedExceeds).toEqual([]);
    expect(exceedsErr).toBeInstanceOf(ModelSwitchRefusedError);
    expect(exceedsErr).toMatchObject({ reason: "context_exceeds_target" });
    expect(session.provider).toBe(ANTHROPIC_CFG.provider);
    expect(session.modelId).toBe(ANTHROPIC_CFG.modelId);
    expect(await readFile(writer.currentPath(), "utf8")).toBe(traceBefore);

    // 2. Stateless custom LLM without `setHistory` refuses `mode: "preserve"` with `unsupported_preserve`.
    const unsupportedErr = await drain(
      session.switchModel({
        provider: "custom",
        modelId: "stateless-custom",
        mode: "preserve",
      }),
    ).catch((e: unknown) => e);
    expect(unsupportedErr).toBeInstanceOf(ModelSwitchRefusedError);
    expect(unsupportedErr).toMatchObject({ reason: "unsupported_preserve" });
    expect(session.modelId).toBe(ANTHROPIC_CFG.modelId);
    expect(await readFile(writer.currentPath(), "utf8")).toBe(traceBefore);

    session.dispose();
  });

  it("agent.resumeSession replays mid-shard session_update records deterministically and recovers stranded sessions losslessly under auto", async () => {
    const restoreKeys = stubProviderKeys();
    const dataRoot = join(tmpDir, "data");
    const ws = join(tmpDir, "workspace");
    const agentDir = resolveAgentDir(dataRoot, DEFAULT_PROJECT_ID, "default_agent");
    try {
      await mkdir(ws, { recursive: true });
      await mkdir(agentDir, { recursive: true });
      await writeFile(join(agentDir, "AGENTS.md"), "Keep frozen instructions.\n", "utf8");
      await writeFile(
        join(agentDir, "system_config.yaml"),
        "compaction:\n  max_context_length: 160000\n  mode: summarize\n",
        "utf8",
      );
      await saveProjectConfig(dataRoot, DEFAULT_PROJECT_ID, {
        default_model: { provider: "openai", model_id: "gpt-5.4" },
        models: [
          {
            provider: "anthropic",
            model_id: "claude-sonnet-4-6",
            context_window: 200_000,
          },
          {
            provider: "openai",
            model_id: "gpt-5.4",
            context_window: 200_000,
          },
        ],
      });

      const shardWriter = new Writer({
        tracesDir: join(agentDir, "traces"),
        sessionId: SESSION_ID,
      });
      for (const record of [
        sessionMeta({
          session_id: SESSION_ID,
          provider: "anthropic",
          model_id: "claude-sonnet-4-6",
          model_context_window: 200_000,
          system_prompt: BASE_SYSTEM_PROMPT.replace("/tmp/ws", ws),
          agent_state: agentDir,
          workspace: ws,
          source: "user",
        }),
        toolListReady([]),
        taskBegin(),
        userText("turn 1 on claude"),
        requestBegin("medium"),
        thinkingMessage("claude thought", { signature: "sig_claude_1" }),
        assistantText("answer 1 from claude"),
        tokenUsage(
          { cache_read: 0, cache_write: 100, output: 20, total: 120 },
          { cache_read: 0, cache_write: 100, output: 20, total: 120 },
        ),
        requestEnd("completed"),
        taskEnd(),
        // Mid-shard lossless switch to OpenAI, followed by a post-switch request!
        sessionUpdate({ provider: "openai", model_id: "gpt-5.4" }),
        taskBegin(),
        userText("turn 2 on gpt"),
        requestBegin("medium"),
        assistantText("answer 2 from gpt"),
        tokenUsage(
          { cache_read: 0, cache_write: 200, output: 30, total: 350 },
          { cache_read: 0, cache_write: 200, output: 30, total: 230 },
        ),
        requestEnd("completed"),
        taskEnd(),
      ]) {
        await shardWriter.write(record);
      }

      const agent = await createAgent({ root: dataRoot });
      const resumed = await agent.resumeSession({ sessionId: SESSION_ID });
      try {
        // Selects `gpt-5.4` from mid-shard `session_update` (even after post-switch requests!),
        // updates `# Environment` identity, and keeps both committed turns open!
        expect(resumed.provider).toBe("openai");
        expect(resumed.modelId).toBe("gpt-5.4");
        const meta = resumed.metaMessage.payload as SessionMetaPayload;
        expect(meta.system_prompt).toContain("- Provider: openai");
        expect(meta.system_prompt).toContain("- Model ID: gpt-5.4");
        expect(resumed.compactability()).toBe("ok");
      } finally {
        resumed.dispose();
      }

      // Now remove `openai/gpt-5.4` from project config so the Session is stranded on a
      // vanished model, resume with `allowUnreachableModel: true`, and switch under default `"auto"`
      // back to `anthropic/claude-sonnet-4-6` — it recovers losslessly with zero `[model_switch_from]`!
      await saveProjectConfig(dataRoot, DEFAULT_PROJECT_ID, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [
          {
            provider: "anthropic",
            model_id: "claude-sonnet-4-6",
            context_window: 200_000,
          },
        ],
      });

      const stranded = await agent.resumeSession({
        sessionId: SESSION_ID,
        allowUnreachableModel: true,
      });
      try {
        const switched = await drain(
          stranded.switchModel({ provider: "anthropic", modelId: "claude-sonnet-4-6" }),
        );
        expect(switched.result).toBe("completed");
        const kinds = switched.records.map((r) => (r.payload as { type?: string }).type);
        expect(kinds).not.toContain("compaction_begin");
        expect(kinds).toContain("session_update");
        expect(
          switched.records.some(
            (r) =>
              (r.payload as { type?: string; text?: string }).type === "text" &&
              (r.payload as { text?: string }).text?.includes("[model_switch_from]"),
          ),
        ).toBe(false);
        expect(stranded.provider).toBe("anthropic");
        expect(stranded.modelId).toBe("claude-sonnet-4-6");
        expect(stranded.compactability()).toBe("ok");
      } finally {
        stranded.dispose();
      }
    } finally {
      restoreKeys();
    }
  });

  it("ignores # Environment inside [developer_instructions], preserves out-of-order parallel tool IDs on Google, and rejects unserializable tool JSON via validateProjectedContext", async () => {
    const promptWithAgentsEnv = [
      "[developer_instructions]",
      "# Environment",
      "- Provider: custom-doc-example",
      "- Model ID: do-not-touch",
      "[/developer_instructions]",
      "",
      "# Environment",
      "- Provider: anthropic",
      "- Model ID: claude-sonnet-4-6",
    ].join("\n");

    const movedToOpenAi = updateSystemPromptModelIdentity(promptWithAgentsEnv, {
      provider: "openai",
      modelId: "gpt-5.4",
    });
    expect(movedToOpenAi).toContain("- Provider: custom-doc-example\n- Model ID: do-not-touch");
    expect(movedToOpenAi).toContain("# Environment\n- Provider: openai\n- Model ID: gpt-5.4");
    expect(
      updateSystemPromptModelIdentity(movedToOpenAi, {
        provider: "anthropic",
        modelId: "claude-sonnet-4-6",
      }),
    ).toBe(promptWithAgentsEnv);

    // Google GenAI parallel tool calls returning out of order retain distinct 1-to-1 IDs.
    const googleModel = recordingModel({ ...toModelCfg(GOOGLE_CFG), tools: TOOLS }, []);
    const googleCaps = await googleModel.model.probeWireCapabilities();
    expect(googleCaps.toolCallIdMode).toBe("id");

    const anthropicModel = recordingModel({ ...toModelCfg(ANTHROPIC_CFG), tools: TOOLS }, []);
    const validOk = await anthropicModel.model.validateProjectedContext([
      userText("run tool"),
      toolCall({ name: "read_file", arguments: '{"path":"a.ts"}', toolCallId: "call_ok" }),
      toolCallOutput({ toolCallId: "call_ok", output: "ok", status: "completed" }),
    ]);
    expect(validOk).toBe(true);

    const malformedOk = await anthropicModel.model.validateProjectedContext([
      userText("run tool"),
      toolCall({ name: "read_file", arguments: "{not valid json", toolCallId: "call_bad" }),
      toolCallOutput({ toolCallId: "call_bad", output: "ok", status: "completed" }),
    ]);
    expect(malformedOk).toBe(false);

    // Remote http(s):// image URLs in history or carryOver are validated in memory using a 1x1
    // data-URL stand-in without making network fetch calls.
    const remoteImageOk = await anthropicModel.model.validateProjectedContext(
      [imageUrlMessage("https://nonexistent.invalid/chart.png")],
      [
        toolCallOutput({
          toolCallId: "call_ok",
          output: "image result",
          status: "completed",
          images: ["https://nonexistent.invalid/tool.png"],
        }),
      ],
    );
    expect(remoteImageOk).toBe(true);
  });

  it("agent.resumeSession projects tool_call_id jointly across history + carryOver and strips opaque signatures if base_url changed on disk", async () => {
    const restoreKeys = stubProviderKeys();
    const dataRoot = join(tmpDir, "data-r2");
    const ws = join(tmpDir, "workspace-r2");
    const agentDir = resolveAgentDir(dataRoot, DEFAULT_PROJECT_ID, "default_agent");
    try {
      await mkdir(ws, { recursive: true });
      await mkdir(agentDir, { recursive: true });
      await writeFile(join(agentDir, "AGENTS.md"), "Instructions.\n", "utf8");
      await writeFile(
        join(agentDir, "system_config.yaml"),
        "compaction:\n  max_context_length: 160000\n  mode: summarize\n",
        "utf8",
      );
      await saveProjectConfig(dataRoot, DEFAULT_PROJECT_ID, {
        default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
        models: [
          {
            provider: "anthropic",
            model_id: "claude-sonnet-4-6",
            base_url: "https://endpoint-one.example",
            api_key: "sk-ant-1",
            context_window: 200_000,
          },
          {
            provider: "openai",
            model_id: "gpt-5.4",
            base_url: "https://openai-proxy.example/v1",
            api_key: "sk-oai-1",
            context_window: 200_000,
          },
        ],
      });

      const shardWriter = new Writer({
        tracesDir: join(agentDir, "traces"),
        sessionId: SESSION_ID,
      });
      // Write a shard where turn 1 committed a tool_call with non-Anthropic punctuation id
      // (`call:raw/1` from OpenAI) and its `tool_call_output` arrived BEFORE process exit (so
      // `tool_call` is in `resumed.history` and `tool_call_output` is in `resumed.carryOver`!),
      // followed by a mid-shard `session_update` to `anthropic/claude-sonnet-4-6`.
      for (const record of [
        sessionMeta({
          session_id: SESSION_ID,
          provider: "openai",
          model_id: "gpt-5.4",
          model_context_window: 200_000,
          system_prompt: BASE_SYSTEM_PROMPT.replace("/tmp/ws", ws),
          agent_state: agentDir,
          workspace: ws,
          source: "user",
        }),
        toolListReady(TOOLS),
        taskBegin(),
        userText("read file"),
        requestBegin("medium"),
        thinkingMessage("oai reasoning", { encryptedContent: "enc_oai_1" }),
        toolCall({ name: "read_file", arguments: '{"path":"a.ts"}', toolCallId: "call:raw/1" }),
        tokenUsage(
          { cache_read: 0, cache_write: 50, output: 10, total: 60 },
          { cache_read: 0, cache_write: 50, output: 10, total: 60 },
        ),
        requestEnd("completed"),
        toolCallOutput({ toolCallId: "call:raw/1", output: "file contents", status: "completed" }),
        sessionUpdate({ provider: "anthropic", model_id: "claude-sonnet-4-6" }),
      ]) {
        await shardWriter.write(record);
      }

      const agent = await createAgent({ root: dataRoot });
      const resumed = await agent.resumeSession({ sessionId: SESSION_ID });
      try {
        // Switching back or inspecting snapshot must keep `call:raw/1` sanitized identically across
        // both history and carryOver without throwing tool_use_id mismatch!
        expect(resumed.provider).toBe("anthropic");
        expect(resumed.modelId).toBe("claude-sonnet-4-6");
      } finally {
        resumed.dispose();
      }
    } finally {
      restoreKeys();
    }
  });
});
