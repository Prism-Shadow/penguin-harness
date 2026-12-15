/**
 * Shared interactive CLI options (`src/chat/options.ts`) and UI-neutral slash command /
 * composer-mode parsing (`src/interactive/slash-commands.ts`).
 *
 * - Given a fresh interactive invocation with only one of `--model-id` or `--provider`,
 *   validation rejects it on stderr with exit code 1.
 * - Given `--resume` combined with `--workspace`, `--model-id`, or `--provider` (even half a
 *   model pair), validation rejects it on stdout with exit code 1 using the resume error.
 * - Given valid fresh or `--resume` flags, validation normalizes approval mode, thinking level,
 *   and verbose flag without contacting any server.
 * - Given built-in slash command lines, `parseSlashCommand` classifies each command and leaves
 *   ordinary text and prefix lookalikes (`/thinkingmore`, `/goalie`, `/exiting`) untouched.
 * - Given an installed plugin composer mode, a bare invocation toggles it on then off without
 *   a body, while an invocation with a body enables it and returns that body; an unknown slash
 *   command does not match.
 */
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getMessages, resolveConnection, ServerClient } from "@prismshadow/penguin-server/cli";
import { addInteractiveOptions, validateInteractiveOptions } from "../src/chat/options.js";
import {
  isExitCommand,
  parseSlashCommand,
  resolveComposerMode,
} from "@prismshadow/penguin-cli-runtime/interactive/slash-commands";
import { FakeServer } from "@prismshadow/penguin-cli-runtime/testing";

const t = getMessages("en");

describe("interactive CLI options", () => {
  it("rejects half-specified model pairs on stderr before connecting", () => {
    const missingProvider = validateInteractiveOptions({ modelId: "m1" }, t);
    expect(missingProvider).toEqual({
      ok: false,
      stream: "stderr",
      message: t.error(t.modelRefIncomplete()),
      exitCode: 1,
    });

    const missingModel = validateInteractiveOptions({ provider: "openrouter" }, t);
    expect(missingModel).toEqual({
      ok: false,
      stream: "stderr",
      message: t.error(t.modelRefIncomplete()),
      exitCode: 1,
    });
  });

  it("rejects --resume overrides on stdout even when only one model flag is present", () => {
    for (const override of [
      { resume: true as const, workspace: "/tmp/ws" },
      { resume: "sess-1", modelId: "m1" },
      { resume: "sess-1", provider: "openrouter" },
    ]) {
      const result = validateInteractiveOptions(override, t);
      expect(result).toEqual({
        ok: false,
        stream: "stdout",
        message: t.error(t.resumeNoOverride()),
        exitCode: 1,
      });
    }
  });

  it("registers and normalizes shared interactive flags onto any Commander command", () => {
    const cmd = addInteractiveOptions(new Command("interactive"), t);
    cmd.parse(
      [
        "--project-id",
        "proj-1",
        "--agent-id",
        "agent-1",
        "--workspace",
        "/srv/ws",
        "--model-id",
        "m1",
        "--provider",
        "p1",
        "--approve",
        "read-only",
        "--thinking",
        "HIGH",
        "--verbose",
        "--server",
        "http://127.0.0.1:7399",
      ],
      { from: "user" },
    );

    const validated = validateInteractiveOptions(cmd.opts(), t);
    expect(validated).toEqual({
      ok: true,
      options: {
        projectId: "proj-1",
        agentId: "agent-1",
        workspace: "/srv/ws",
        modelId: "m1",
        provider: "p1",
        approve: "read-only",
        approvalMode: "read-only",
        thinking: "high",
        verbose: true,
        server: "http://127.0.0.1:7399",
      },
    });
  });
});

describe("parseSlashCommand", () => {
  it("classifies built-in interactive slash commands", () => {
    expect(parseSlashCommand("/exit")).toEqual({ kind: "exit" });
    expect(parseSlashCommand("/quit")).toEqual({ kind: "exit" });
    expect(isExitCommand("/exit")).toBe(true);
    expect(isExitCommand("/quit")).toBe(true);
    expect(isExitCommand("/exit now")).toBe(false);

    expect(parseSlashCommand("/verbose")).toEqual({ kind: "verbose" });
    expect(parseSlashCommand("/compact")).toEqual({ kind: "compact" });
    expect(parseSlashCommand("/clear")).toEqual({ kind: "clear" });

    expect(parseSlashCommand("/thinking")).toEqual({
      kind: "thinking",
      result: { ok: true, level: null },
    });
    expect(parseSlashCommand("/thinking xhigh")).toEqual({
      kind: "thinking",
      result: { ok: true, level: "xhigh" },
    });

    expect(parseSlashCommand("/switch-model")).toEqual({
      kind: "switch-model",
      result: { ok: true, target: null },
    });
    expect(parseSlashCommand("/switch-model openrouter anthropic/claude-opus-5")).toEqual({
      kind: "switch-model",
      result: { ok: true, target: { provider: "openrouter", modelId: "anthropic/claude-opus-5" } },
    });

    expect(parseSlashCommand("/goal:500k ship phase 1")).toEqual({
      kind: "goal",
      result: { ok: true, budget: 500_000, objective: "ship phase 1" },
    });
    expect(parseSlashCommand("/goal")).toEqual({
      kind: "goal",
      result: { ok: false, reason: "usage" },
    });
  });

  it("leaves ordinary messages and prefix lookalikes unclassified", () => {
    for (const line of [
      "hello",
      "/thinkingmore",
      "/switch-model-extra",
      "/goalie save",
      "/verbose extra",
      "/compact now",
      "/clear all",
      "/outline draft",
    ]) {
      expect(parseSlashCommand(line)).toBeNull();
    }
  });
});

describe("resolveComposerMode", () => {
  let server: FakeServer;
  let uninstall: () => void;

  beforeEach(() => {
    server = new FakeServer();
    uninstall = server.install();
  });
  afterEach(() => {
    uninstall();
  });

  it("toggles an installed composer mode on bare commands and enables it when given a body", async () => {
    server.plugins.library = [{ name: "discuss", composerMode: true, composerCommand: "outline" }];
    server.plugins.agentHooks.set("default_project/default_agent", ["discuss"]);
    const client = new ServerClient(await resolveConnection({}, t), t);
    const active = new Set<string>();

    const first = await resolveComposerMode(
      client,
      "default_project",
      "default_agent",
      "/outline",
      active,
    );
    expect(first).toEqual({
      matched: true,
      name: "discuss",
      command: "outline",
      enabled: true,
      body: "",
    });
    expect([...active]).toEqual(["discuss"]);

    // With a body, the mode stays enabled even though it was already active.
    const withBody = await resolveComposerMode(
      client,
      "default_project",
      "default_agent",
      "/outline write spec",
      active,
    );
    expect(withBody).toEqual({
      matched: true,
      name: "discuss",
      command: "outline",
      enabled: true,
      body: "write spec",
    });
    expect([...active]).toEqual(["discuss"]);

    // A second bare invocation toggles it back off.
    const toggledOff = await resolveComposerMode(
      client,
      "default_project",
      "default_agent",
      "/outline",
      active,
    );
    expect(toggledOff).toEqual({
      matched: true,
      name: "discuss",
      command: "outline",
      enabled: false,
      body: "",
    });
    expect([...active]).toEqual([]);

    // Uninstalled slash command leaves active modes untouched.
    const unknown = await resolveComposerMode(
      client,
      "default_project",
      "default_agent",
      "/unknown",
      active,
    );
    expect(unknown).toEqual({ matched: false });
  });
});
