import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  agentDir,
  createAgent,
  saveProjectConfig,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import { AgentNotFoundError, isAgentNotFoundError } from "../src/sdk-agent.js";
import { openExistingSdkAgent } from "../src/plugin.js";

const rejectOf = (p: Promise<unknown>) =>
  p.then(
    () => {
      throw new Error("expected rejection");
    },
    (err: unknown) => err,
  );

describe("L2 SDK Agent acquisition", () => {
  let root: string;
  const open = (agentId: string, dir?: string) =>
    openExistingSdkAgent({ root, projectId: "p1", agentId, ...(dir ? { agentDir: dir } : {}) });

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-l2-sdk-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("opens an existing Agent freshly per call and rejects mismatched agentDir", async () => {
    await saveProjectConfig(root, "p1", {
      default_model: { provider: "anthropic", model_id: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", model_id: "claude-sonnet-4-6", context_window: 128_000 }],
    });
    await createAgent({ root, projectId: "p1", agentId: "a1" });

    const first = await open("a1", agentDir(root, "p1", "a1"));
    const second = await open("a1");
    expect(first.state.agentId).toBe("a1");
    expect(second).not.toBe(first);

    await expect(open("a1", path.join(root, "wrong-dir", "a1"))).rejects.toThrow(
      "does not match canonical Agent directory",
    );
  });

  it("refuses missing Agents without side effects and distinguishes malformed or directory configs", async () => {
    await expect(open("ghost")).rejects.toBeInstanceOf(AgentNotFoundError);
    expect(fsSync.existsSync(path.join(root, "projects"))).toBe(false);

    const corruptCfg = systemConfigPath(root, "p1", "corrupt");
    await fs.mkdir(path.dirname(corruptCfg), { recursive: true });
    await fs.writeFile(corruptCfg, "not_system_prompt: true\n", "utf8");
    const corrupt = await rejectOf(open("corrupt"));
    expect(corrupt).toBeInstanceOf(Error);
    expect(isAgentNotFoundError(corrupt)).toBe(false);

    await fs.mkdir(systemConfigPath(root, "p1", "dir_cfg"), { recursive: true });
    const dirCfg = await rejectOf(open("dir_cfg"));
    expect(dirCfg).toBeInstanceOf(Error);
    expect(isAgentNotFoundError(dirCfg)).toBe(false);
  });
});
