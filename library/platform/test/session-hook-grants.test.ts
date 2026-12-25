import { describe, expect, it } from "vitest";
import type { SessionHookGrant, SessionSource } from "@prismshadow/penguin-core";
import {
  createServerSessionEvents,
  serverSessionHookAssembly,
} from "../src/session-hook-grants.js";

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

  it("serverSessionHookAssembly returns empty assembly when off", () => {
    const off = serverSessionHookAssembly(
      undefined,
      () => {
        throw new Error("should not query client");
      },
      () => {
        throw new Error("should not query org");
      },
    );
    expect(off).toEqual({});
    expect("sessionEvents" in off).toBe(false);
  });

  it("serverSessionHookAssembly gates sessionEvents by source, client, and org", () => {
    const config = createServerSessionEvents(ROOT, "review", () => {})!;
    const clients = new Map<string, string | null>([
      ["s-web", "web"],
      ["s-cli", "cli"],
      ["s-legacy", null],
      ["s-org-client", "org"],
      ["s-api", "api"],
      ["s-wb", "workbench"],
      ["s-empty", ""],
      ["s-other", "unknown"],
      ["s-org-web", "web"],
      ["s-org-cli", "cli"],
      ["s-org-legacy", null],
    ]);
    const orgs = new Set(["s-org-web", "s-org-cli", "s-org-legacy", "s-org-absent"]);
    const assembly = serverSessionHookAssembly(
      config,
      (id) => clients.get(id),
      (id) => orgs.has(id),
    );
    expect(assembly.sessionEvents).toBeTypeOf("function");

    const resolve = (sessionId: string, source: SessionSource) =>
      assembly.sessionEvents!({ sessionId, source });

    // Allowed: source user/cli + client absent/null/web/cli + non-org.
    for (const source of ["user", "cli"] as const) {
      for (const id of ["s-absent", "s-legacy", "s-web", "s-cli"]) {
        expect(resolve(id, source)).toBe(config);
      }
    }

    // Denied by source, even with allowed client and non-org.
    const deniedSources: SessionSource[] = [
      "api",
      "schedule",
      "subagent",
      "company",
      "workbench",
      "page-2026-01-01-00-00-00-deadbeef",
    ];
    for (const source of deniedSources) {
      expect(resolve("s-web", source)).toBeUndefined();
      expect(resolve("s-absent", source)).toBeUndefined();
    }

    // Denied by client, even with user/cli source and non-org.
    for (const source of ["user", "cli"] as const) {
      for (const id of ["s-org-client", "s-api", "s-wb", "s-empty", "s-other"]) {
        expect(resolve(id, source)).toBeUndefined();
      }
    }

    // Denied by org membership, even with user/cli source and absent/null/web/cli client.
    for (const source of ["user", "cli"] as const) {
      for (const id of ["s-org-absent", "s-org-legacy", "s-org-web", "s-org-cli"]) {
        expect(resolve(id, source)).toBeUndefined();
      }
    }
  });
});
