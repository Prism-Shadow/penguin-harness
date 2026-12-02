/**
 * Two-layer flat compaction policy, PRFC-0045 threshold derivation, strict write vs lenient read,
 * read-only project config loading, and kernel-update migration tests (PRFC-0046).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  applyKernelUpdate,
  CompactionConfigError,
  defaultProjectConfig,
  defaultSystemConfig,
  KERNEL_VERSION,
  loadProjectConfigReadOnly,
  parseCompactionPolicyLenient,
  parseProjectConfigToml,
  projectConfigPath,
  resolveCompactionPolicy,
  resolveCompactionThreshold,
  systemConfigPath,
  validateCompactionPolicyWrite,
} from "../src/index.js";

const tmpDirs: string[] = [];

async function makeTmpDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-compaction-cfg-"));
  tmpDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(tmpDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
});

describe("PRFC-0045 automatic threshold derivation", () => {
  it("derives automatic threshold from declared context window and surcharge tier", () => {
    const standard = resolveCompactionThreshold("auto", 200_000);
    expect(standard.mode).toBe("automatic");
    expect(standard.threshold).toBeGreaterThan(0);
    expect(standard.threshold).toBeLessThan(200_000);

    const tiered = resolveCompactionThreshold("auto", 1_000_000, {
      input: 3,
      cache_read: 0.3,
      cache_write: 3.75,
      output: 15,
      tiers: [{ above_prompt_tokens: 200_000, input: 6, output: 22.5 }],
    });
    expect(tiered.mode).toBe("automatic");
    expect(tiered.surchargeTier).toBe(200_000);
    expect(tiered.threshold).toBeLessThan(200_000);
  });

  it("disables automatic compaction for -1 or legacy <= 0 and clamps manual caps below window", () => {
    expect(resolveCompactionThreshold(-1, 200_000)).toMatchObject({
      mode: "disabled",
      threshold: -1,
    });
    expect(resolveCompactionThreshold(0, 200_000)).toMatchObject({
      mode: "disabled",
      threshold: -1,
    });
    const manual = resolveCompactionThreshold(900_000, 128_000);
    expect(manual.mode).toBe("manual");
    expect(manual.threshold).toBeLessThan(128_000);
  });
});

describe("Two-layer flat compaction policy resolution", () => {
  it("omits compaction from newly created default project and agent configs", () => {
    expect(defaultProjectConfig().compaction).toBeUndefined();
    expect(defaultSystemConfig().compaction).toBeUndefined();
  });

  it("merges per-field and sub-field independently (Agent > Project > default) and lets Agent 'auto' override Project manual cap", () => {
    const resolved = resolveCompactionPolicy({
      project: {
        mode: "summarize",
        max_context_length: 120_000,
        post_turn_ratio: 0.85,
        retain_tokens: 8_000,
        prune_tool_outputs: {
          enabled: true,
          protect_recent_tokens: 25_000,
          strip_old_images: true,
        },
        restore_state: {
          recent_files: false,
          scratchpad_plan: true,
          background_tasks: true,
        },
      },
      agent: {
        max_context_length: "auto",
        prune_tool_outputs: {
          strip_old_images: false,
        },
        restore_state: {
          recent_files: true,
        },
      },
      contextWindow: 200_000,
    });

    // Agent "auto" overrides Project integer 120_000 back to automatic derivation (175_000 on 200k)
    expect(resolved.maxContextLengthSetting).toBe("auto");
    expect(resolved.threshold.mode).toBe("automatic");
    expect(resolved.maxContextLength).toBe(resolved.threshold.threshold);
    expect(resolved.provenance.max_context_length).toBe("agent");

    // Inherited from Project
    expect(resolved.postTurnRatio).toBe(0.85);
    expect(resolved.provenance.post_turn_ratio).toBe("project");
    expect(resolved.retainTokens).toBe(8_000);
    expect(resolved.provenance.retain_tokens).toBe("project");

    // Sub-field merge + per-sub-field provenance for prune_tool_outputs
    expect(resolved.pruneToolOutputs).toEqual({
      enabled: true,
      protectRecentTokens: 25_000,
      stripOldImages: false,
    });
    expect(resolved.provenance.prune_tool_outputs).toEqual({
      enabled: "project",
      protect_recent_tokens: "project",
      strip_old_images: "agent",
    });

    // Sub-field merge + per-sub-field provenance for restore_state
    expect(resolved.restoreState).toEqual({
      recentFiles: true,
      scratchpadPlan: true,
      backgroundTasks: true,
    });
    expect(resolved.provenance.restore_state).toEqual({
      recent_files: "agent",
      scratchpad_plan: "project",
      background_tasks: "project",
    });

    // Built-in defaults
    expect(resolved.maxSessionTurns).toBe(-1);
    expect(resolved.provenance.max_session_turns).toBe("default");
    expect(resolved.maxConsecutiveFailures).toBe(3);
    expect(resolved.provenance.max_consecutive_failures).toBe("default");
  });

  it("supports boolean shorthands for prune_tool_outputs and restore_state", () => {
    const resolved = resolveCompactionPolicy({
      project: {
        prune_tool_outputs: false,
        restore_state: false,
      },
      agent: {
        restore_state: { background_tasks: true },
      },
      contextWindow: 200_000,
    });

    expect(resolved.pruneToolOutputs.enabled).toBe(false);
    expect(resolved.restoreState).toEqual({
      recentFiles: false,
      scratchpadPlan: false,
      backgroundTasks: true,
    });
  });
});

describe("Strict write validation vs lenient read parsing", () => {
  it("rejects deprecated steps/pre_turn, unknown keys, and out-of-range scalars on strict write", () => {
    expect(() =>
      validateCompactionPolicyWrite({ steps: [{ type: "summarize" }] }, { scope: "agent" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ pre_turn: { mask_observations: {} } }, { scope: "agent" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ unknown_field: 123 }, { scope: "project" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ post_turn_ratio: 0.4 }, { scope: "project" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ post_turn_ratio: 1.0 }, { scope: "project" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ max_consecutive_failures: 0 }, { scope: "project" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite({ retain_tokens: -5 }, { scope: "project" }),
    ).toThrow(CompactionConfigError);
    expect(() =>
      validateCompactionPolicyWrite(
        { summarize_model: { provider: "openai" } },
        { scope: "project" },
      ),
    ).toThrow(CompactionConfigError);
    // Project scope rejects agent-only prompt fields
    expect(() => validateCompactionPolicyWrite({ prompt: "custom" }, { scope: "project" })).toThrow(
      CompactionConfigError,
    );
    // Agent scope accepts valid flat + agent-only prompt fields
    const validated = validateCompactionPolicyWrite(
      {
        mode: "summarize",
        max_context_length: "auto",
        post_turn_ratio: 0.85,
        retain_tokens: 4000,
        prompt: "custom prompt",
        max_rounds: 3,
      },
      { scope: "agent" },
    );
    expect(validated.mode).toBe("summarize");
    expect(validated.max_context_length).toBe("auto");
    expect(validated.retain_tokens).toBe(4000);
  });

  it("leniently parses unknown/deprecated keys and out-of-range scalars with warnings without throwing", () => {
    const parsed = parseCompactionPolicyLenient(
      {
        mode: "summarize",
        max_context_length: 150_000,
        post_turn_ratio: 0.25,
        max_consecutive_failures: 0,
        steps: [{ type: "summarize" }],
        pre_turn: {},
        bogus_key: true,
      },
      { scope: "agent" },
    );

    expect(parsed.layer.mode).toBe("summarize");
    expect(parsed.layer.max_context_length).toBe(150_000);
    expect(parsed.layer.post_turn_ratio).toBeUndefined();
    expect(parsed.warnings.length).toBeGreaterThanOrEqual(4);
    expect(parsed.warnings.some((w) => w.includes("steps"))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes("pre_turn"))).toBe(true);
    expect(parsed.warnings.some((w) => w.includes("bogus_key"))).toBe(true);
  });
});

describe("loadProjectConfigReadOnly and kernel update migration", () => {
  it("loads project config read-only without creating or mutating .project_config.toml", async () => {
    const root = await makeTmpDir();
    const projectId = "proj_ro";
    const filePath = projectConfigPath(root, projectId);

    // Missing file -> returns empty default without writing to disk
    const missing = await loadProjectConfigReadOnly(root, projectId);
    expect(missing.exists).toBe(false);
    expect(missing.config.compaction).toBeUndefined();
    await expect(fs.access(filePath)).rejects.toThrow();

    // Existing file with unknown compaction key -> byte-identical before and after read
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const raw = `
default_model = { provider = "openai", model_id = "gpt-5" }

[compaction]
mode = "summarize"
max_context_length = 128000
legacy_unknown = true
`;
    await fs.writeFile(filePath, raw, "utf8");
    const loaded = await loadProjectConfigReadOnly(root, projectId);
    expect(loaded.exists).toBe(true);
    expect(loaded.config.compaction?.mode).toBe("summarize");
    expect(loaded.config.compaction?.max_context_length).toBe(128_000);
    expect(loaded.compactionWarnings.some((w) => w.includes("legacy_unknown"))).toBe(true);
    expect(await fs.readFile(filePath, "utf8")).toBe(raw);
  });

  it("clears untouched legacy seeded compaction on kernel update while preserving customized Runtime tabs", async () => {
    const root = await makeTmpDir();
    const projectId = "p1";

    // Untouched legacy seeded Runtime tab (exact pre-handoff generation matching superseded hash)
    const untouchedCfg = systemConfigPath(root, projectId, "untouched");
    await fs.mkdir(path.dirname(untouchedCfg), { recursive: true });
    await fs.writeFile(
      untouchedCfg,
      [
        'kernel_version: "2026-10-19"',
        "name: untouched",
        "max_turns: -1",
        "model:",
        "  max_tokens: 32000",
        "  thinking_level: medium",
        "  timeoutMs: 600000",
        "compaction:",
        "  max_context_length: 256000",
        "  max_session_turns: -1",
        "  mode: summarize",
        '  prompt: "Summarize the task transcript above. The summary will replace the transcript as its only record, so include everything needed to continue the task — the original request, current state, next steps, and any learnings. Do not call any tools; reply with text only, in exactly this format and nothing after it:\\n\\n[summary]put the summary text here...[/summary]"',
      ].join("\n") + "\n",
      "utf8",
    );

    const untouchedRes = await applyKernelUpdate(root, projectId, "untouched");
    expect(untouchedRes.kernelVersion).toBe(KERNEL_VERSION);
    expect(untouchedRes.advanced).toContain("runtime");
    const updatedRaw = await fs.readFile(untouchedCfg, "utf8");
    expect(updatedRaw).not.toContain("max_context_length: 256000");

    // Customized Runtime tab (custom max_turns) is preserved in full!
    const customCfg = systemConfigPath(root, projectId, "custom");
    await fs.mkdir(path.dirname(customCfg), { recursive: true });
    await fs.writeFile(
      customCfg,
      [
        'kernel_version: "2026-11-01"',
        "name: custom",
        "max_turns: 25",
        "model:",
        "  max_tokens: 32000",
        "  thinking_level: medium",
        "  timeoutMs: 600000",
        "compaction:",
        "  max_context_length: 180000",
        "  mode: summarize",
      ].join("\n") + "\n",
      "utf8",
    );

    const customRes = await applyKernelUpdate(root, projectId, "custom");
    expect(customRes.kept).toContain("runtime");
    const keptRaw = await fs.readFile(customCfg, "utf8");
    expect(keptRaw).toContain("max_context_length: 180000");
  });

  it("sanitizes TOML syntax errors and lenient compaction warnings so api_key values are never leaked", () => {
    const brokenToml = [
      "[[models]]",
      'provider = "openai"',
      'model_id = "gpt-5"',
      'api_key = "SUPER_SECRET_KEY_MARKER"',
      "[compaction",
      'mode = "summarize"',
    ].join("\n");
    let caught = "";
    try {
      parseProjectConfigToml(brokenToml);
    } catch (err) {
      caught = err instanceof Error ? err.message : String(err);
    }
    expect(caught).toContain("line 5");
    expect(caught).not.toContain("SUPER_SECRET_KEY_MARKER");

    const lenient = parseCompactionPolicyLenient(
      {
        mode: { secret: "LEAK_OBJECT_MARKER" },
        max_context_length: "LEAK_SCALAR_MARKER",
        post_turn_ratio: 99,
      },
      { scope: "project" },
    );
    expect(lenient.warnings.length).toBeGreaterThanOrEqual(3);
    for (const w of lenient.warnings) {
      expect(w).not.toContain("LEAK_OBJECT_MARKER");
      expect(w).not.toContain("LEAK_SCALAR_MARKER");
    }
  });
});
