import { describe, expect, it } from "vitest";
import type {
  CreateAgentOptions,
  SessionEventConfig,
  SessionHookGrant,
} from "@prismshadow/penguin-core";
import {
  SessionService,
  type SessionServiceDeps,
} from "@prismshadow/penguin-library-session/session-service";
import { SessionSources } from "@prismshadow/penguin-library-session/runtime/session-sources";
import { createServerSessionEvents } from "../src/session-hook-grants.js";
import { createCoreSessionLoader } from "../src/session-manager.js";
import { sessionRow } from "./fixtures/session.js";

const ROOT = "/srv/penguin-data";
const BASE_GRANT: SessionHookGrant = {
  identity: "penguin-server",
  hostname: "box-a",
  workspaceDir: "/srv/ws/app",
  projectId: "p1",
  agentId: "a1",
  file: "/srv/ws/app/.codex/hooks.json",
  event: "SessionStart",
  digest: "a".repeat(64),
  handler: { type: "command", command: "echo hello" },
};

describe("session-hook-grants", () => {
  it("fails closed on absent, empty, wildcard, path, or malformed env values", () => {
    const validId = "f".repeat(64);
    for (const raw of [
      undefined,
      "",
      "   ",
      "*",
      "all",
      "REVIEW",
      "review ",
      `review,${validId}`,
      `${validId},*`,
      `${validId},`,
      "./.codex/hooks.json",
      "deadbeef",
    ]) {
      expect(createServerSessionEvents(ROOT, raw)).toBeUndefined();
    }
    expect(createServerSessionEvents("", "review")).toBeUndefined();
  });

  it("review mode binds service identity, no home, denies execution, logs safe JSON", async () => {
    const lines: string[] = [];
    const cfg = createServerSessionEvents(ROOT, "review", (line) => lines.push(line));
    expect(cfg).toBeDefined();
    expect(cfg!.identity).toBe("penguin-server");
    expect("codexHome" in cfg!).toBe(false);

    const trickyGrant: SessionHookGrant = {
      ...BASE_GRANT,
      workspaceDir: `/srv/ws/\x1b[31mred\n\x9b2J/${"x".repeat(300)}`,
      handler: { type: "command", command: "echo SUPER_SECRET_CMD" },
    };

    expect(await cfg!.authorize(trickyGrant)).toBe(false);
    expect(await cfg!.authorize(trickyGrant)).toBe(false);
    expect(lines).toHaveLength(1);
    const rawLine = lines[0]!;
    expect(rawLine).not.toMatch(/[\x00-\x1f\x7f-\x9f]/);
    expect(rawLine).not.toContain("SUPER_SECRET_CMD");
    expect(rawLine).not.toContain("handler");

    const parsed = JSON.parse(rawLine) as Record<string, string>;
    expect(parsed.reviewId).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.event).toBe("SessionStart");
    expect(parsed.file).toBe(BASE_GRANT.file);
    expect(parsed.workspaceDir!.length).toBeLessThanOrEqual(256);
    expect(parsed.command).toBeUndefined();
    expect(parsed.handler).toBeUndefined();
  });

  it("allowlist authorizes exact scope and denies changed hash, agent, or bound fields", async () => {
    const lines: string[] = [];
    const review = createServerSessionEvents(ROOT, "review", (line) => lines.push(line))!;
    expect(await review.authorize(BASE_GRANT)).toBe(false);
    const reviewId = (JSON.parse(lines[0]!) as { reviewId: string }).reviewId;

    const allow = createServerSessionEvents(ROOT, `${"0".repeat(64)}, ${reviewId}`)!;
    expect(await allow.authorize(BASE_GRANT)).toBe(true);

    // Changing only handler.command (same digest) must require a different grant.
    const changedCommand: SessionHookGrant = {
      ...BASE_GRANT,
      handler: { type: "command", command: "echo other" },
    };
    expect(await allow.authorize(changedCommand)).toBe(false);
    expect(await review.authorize(changedCommand)).toBe(false);
    const changedCommandId = (JSON.parse(lines[1]!) as { reviewId: string }).reviewId;
    expect(changedCommandId).not.toBe(reviewId);
    const allowChanged = createServerSessionEvents(ROOT, changedCommandId)!;
    expect(await allowChanged.authorize(changedCommand)).toBe(true);
    expect(await allowChanged.authorize(BASE_GRANT)).toBe(false);

    // Changed digest, agent, project, workspace, file, event, handler, host, identity, or root fail closed.
    const mutations: SessionHookGrant[] = [
      { ...BASE_GRANT, digest: "b".repeat(64) },
      { ...BASE_GRANT, agentId: "a2" },
      { ...BASE_GRANT, projectId: "p2" },
      { ...BASE_GRANT, workspaceDir: "/srv/ws/other" },
      { ...BASE_GRANT, file: "/srv/ws/app/.codex/other.json" },
      { ...BASE_GRANT, event: "Stop" },
      { ...BASE_GRANT, handler: { type: "command", command: "echo hello", timeout: 10 } },
      { ...BASE_GRANT, handler: { type: "mcp_tool", server: "s1", tool: "t1" } },
      { ...BASE_GRANT, handler: { type: "command", command: "" } },
      { ...BASE_GRANT, hostname: "box-b" },
      { ...BASE_GRANT, identity: "end-user" },
      { ...BASE_GRANT, digest: "" },
    ];
    for (const mutated of mutations) {
      expect(await allow.authorize(mutated)).toBe(false);
    }

    const otherRoot = createServerSessionEvents("/srv/other-data", reviewId)!;
    expect(await otherRoot.authorize(BASE_GRANT)).toBe(false);
  });

  it("forwards sessionEvents only for normal CLI/Web sessions on create and resume", async () => {
    const sessionEvents = createServerSessionEvents(ROOT, "review", () => {})!;
    const seen: Array<SessionEventConfig | undefined> = [];
    const probeCreateAgent = (async (opts: CreateAgentOptions) => {
      seen.push(opts.sessionEvents);
      throw new Error("probe");
    }) as unknown as SessionServiceDeps["createAgent"];

    const svc = new SessionService({
      root: ROOT,
      createAgent: probeCreateAgent,
      sessions: {} as SessionServiceDeps["sessions"],
      manager: {
        noticeModelConfigEdit: async () => {},
      } as unknown as SessionServiceDeps["manager"],
      projectConfig: {} as SessionServiceDeps["projectConfig"],
      sources: new SessionSources(),
      traceIndex: {} as SessionServiceDeps["traceIndex"],
      traceStore: {} as SessionServiceDeps["traceStore"],
      sessionEvents,
    });

    const createCases: Array<{
      args: Partial<Parameters<SessionService["createSession"]>[0]>;
      expected: SessionEventConfig | undefined;
    }> = [
      { args: {}, expected: sessionEvents },
      { args: { client: "web" }, expected: sessionEvents },
      { args: { client: "cli", source: "cli" }, expected: sessionEvents },
      { args: { client: "org", source: "company" }, expected: undefined },
      { args: { client: "api", source: "api" }, expected: undefined },
      { args: { client: "workbench", source: "workbench" }, expected: undefined },
      { args: { source: "schedule" }, expected: undefined },
    ];
    for (const { args, expected } of createCases) {
      seen.length = 0;
      await expect(
        svc.createSession({
          projectId: "p1",
          agentId: "a1",
          provider: "custom",
          modelId: "m1",
          ...args,
        }),
      ).rejects.toThrow("probe");
      expect(seen).toEqual([expected]);
    }

    const sources = new SessionSources();
    sources.set("s-sched", "schedule");
    sources.set("s-sub", "subagent");
    sources.set("s-cli", "cli");
    const loader = createCoreSessionLoader(ROOT, sources, {
      sessionEvents,
      createAgent: probeCreateAgent,
    });

    const resumeCases = [
      { row: sessionRow("s-web", { client: "web" }), expected: sessionEvents },
      { row: sessionRow("s-cli", { client: "cli" }), expected: sessionEvents },
      { row: sessionRow("s-legacy", { client: null }), expected: sessionEvents },
      { row: sessionRow("s-org", { client: "org" }), expected: undefined },
      { row: sessionRow("s-api", { client: "api" }), expected: undefined },
      { row: sessionRow("s-wb", { client: "workbench" }), expected: undefined },
      { row: sessionRow("s-sched", { client: "web" }), expected: undefined },
      { row: sessionRow("s-sub", { client: "web" }), expected: undefined },
    ];
    for (const { row, expected } of resumeCases) {
      seen.length = 0;
      await expect(loader.load(row)).rejects.toThrow("probe");
      expect(seen).toEqual([expected]);
    }
  });
});
