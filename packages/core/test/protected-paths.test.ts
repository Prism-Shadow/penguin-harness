import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  normalizeNtfsSegment,
  protectedPathHit,
  withCommandPolicy,
} from "../src/index.js";
import type { ApprovalContext } from "../src/index.js";
import { toolCall } from "@prismshadow/amsp/records";

describe("protectedPathHit & M1 foundation contracts", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-protected-paths-"));
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  it("blocks .vault.toml and .project_config.toml case-insensitively in any directory", async () => {
    expect(await protectedPathHit(path.join(tmpDir, ".vault.toml"), { dataRoot: tmpDir })).toBe(
      ".vault.toml",
    );
    expect(await protectedPathHit(path.join(tmpDir, ".VAULT.TOML"), { dataRoot: tmpDir })).toBe(
      ".vault.toml",
    );
    expect(
      await protectedPathHit(path.join(tmpDir, "sub", ".Project_Config.toml"), {
        dataRoot: tmpDir,
      }),
    ).toBe(".project_config.toml");
    expect(await protectedPathHit(path.join(tmpDir, "README.md"), { dataRoot: tmpDir })).toBeNull();
  });

  it("blocks <dataRoot>/api-token and <dataRoot>/cli-session.json but allows same-named files outside dataRoot", async () => {
    const dataRoot = path.join(tmpDir, "data-root");
    const otherDir = path.join(tmpDir, "workspace");
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.mkdir(otherDir, { recursive: true });

    expect(await protectedPathHit(path.join(dataRoot, "api-token"), { dataRoot })).toBe(
      "api-token",
    );
    expect(await protectedPathHit(path.join(dataRoot, "CLI-SESSION.JSON"), { dataRoot })).toBe(
      "cli-session.json",
    );
    expect(await protectedPathHit(path.join(otherDir, "api-token"), { dataRoot })).toBeNull();
    expect(
      await protectedPathHit(path.join(otherDir, "cli-session.json"), { dataRoot }),
    ).toBeNull();
  });

  it("normalizes Windows NTFS alternate data streams and trailing dots/spaces", async () => {
    expect(normalizeNtfsSegment(".vault.toml::$DATA")).toBe(".vault.toml");
    expect(normalizeNtfsSegment(".vault.toml:stream:$DATA")).toBe(".vault.toml");
    expect(normalizeNtfsSegment(".vault.toml. . ")).toBe(".vault.toml");
    expect(normalizeNtfsSegment("api-token::$DATA")).toBe("api-token");

    const dataRoot = path.join(tmpDir, "data");
    await fs.mkdir(dataRoot, { recursive: true });
    expect(await protectedPathHit(path.join(tmpDir, ".vault.toml::$DATA"), { dataRoot })).toBe(
      ".vault.toml",
    );
    expect(
      await protectedPathHit(`${path.join(tmpDir, ".project_config.toml")}... `, { dataRoot }),
    ).toBe(".project_config.toml");
    expect(await protectedPathHit(path.join(dataRoot, "api-token::$DATA"), { dataRoot })).toBe(
      "api-token",
    );
  });

  it("blocks symlinks pointing to protected files", async () => {
    const dataRoot = path.join(tmpDir, "data");
    const wsDir = path.join(tmpDir, "ws");
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.mkdir(wsDir, { recursive: true });

    const vaultFile = path.join(dataRoot, ".vault.toml");
    const tokenFile = path.join(dataRoot, "api-token");
    await fs.writeFile(vaultFile, "SECRET = '1'\n", "utf8");
    await fs.writeFile(tokenFile, "tok_123\n", "utf8");

    const vaultLink = path.join(wsDir, "harmless.txt");
    const tokenLink = path.join(wsDir, "token-link.txt");
    try {
      await fs.symlink(vaultFile, vaultLink);
      await fs.symlink(tokenFile, tokenLink);
    } catch {
      // Windows without developer mode / symlink privilege may reject symlink creation; skip symlink assertion if so.
      return;
    }

    expect(await protectedPathHit(vaultLink, { dataRoot })).toBe(".vault.toml");
    expect(await protectedPathHit(tokenLink, { dataRoot })).toBe("api-token");
  });

  it("preserves ApprovalContext fields on command-policy ask veto", async () => {
    let capturedContext: ApprovalContext | undefined;
    const wrapped = withCommandPolicy(
      async (_tc, ctx) => {
        capturedContext = ctx;
        return "allow";
      },
      () => ({
        enabled: true,
        rules: [{ name: "ask-git-push", pattern: "^git push", action: "ask" }],
      }),
    );

    const tc = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "git push origin main" }),
      toolCallId: "cm_exec_1_c1",
    });
    const controller = new AbortController();
    const decision = await wrapped(tc, {
      codemode: {
        executionId: "cm_exec_1",
        entrypoint: "tool",
        parentToolCallId: "outer_call_1",
      },
      signal: controller.signal,
    });
    expect(decision).toBe("allow");
    expect(capturedContext).toEqual({
      codemode: {
        executionId: "cm_exec_1",
        entrypoint: "tool",
        parentToolCallId: "outer_call_1",
      },
      signal: controller.signal,
      reason: { kind: "policy", rule: "ask-git-push" },
    });
  });
});
