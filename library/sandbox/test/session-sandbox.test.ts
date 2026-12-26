/**
 * A Session's sandbox policy is its own: snapshotted at creation, changed only on that Session,
 * and bounded for non-admins by the server's settings. Editing the settings afterwards must
 * not reach a Session that already exists.
 */
import { describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import type { SandboxProvider, SandboxSettings } from "@prismshadow/penguin-core/plugin";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { migrate } from "@prismshadow/penguin-library-db/migrations";
import { stampThrough } from "../../../library/db/test/db-migrations-fixtures.js";
import { SCHEMA_SQL } from "@prismshadow/penguin-library-db/schema";
import { SessionsRepo } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionRow } from "@prismshadow/penguin-library-session/repos/sessions";
import type { SessionSandbox } from "@prismshadow/penguin-library-session";
import { SandboxService } from "../src/service.js";
import {
  applySandboxPick,
  sessionSandboxOf,
} from "@prismshadow/penguin-library-session/session-service";

const sqlite = process.getBuiltinModule("node:sqlite");

/** What a server with no sandbox backend mounted says it can enforce: nothing. */
const NO_BACKEND = {
  confinementSupported: false,
  noNetworkSupported: false,
  localNetworkSupported: false,
  maskPathsSupported: false,
  unavailableBackends: [],
};

/** The Sandbox card's presets table as a Session's view carries it with nothing saved. */
const DEFAULT_PRESETS = (
  [
    ["full-access", "Full Access", "完全访问", true, "danger-full-access", "allow-all"],
    ["always-ask", "Always Ask", "每次询问", true, "danger-full-access", "always-ask"],
    ["workspace-write", "Workspace Write", "仅工作区可写", true, "workspace-write", "allow-all"],
    ["read-only", "Read Only", "只读", true, "read-only", "allow-all"],
    [
      "workspace-write-ask",
      "Workspace Write with Ask",
      "仅工作区可写并询问",
      false,
      "workspace-write",
      "always-ask",
    ],
    ["denied-all", "Denied All", "全部拒绝", false, "danger-full-access", "deny-all"],
  ] as const
).map(([id, name, nameZh, enabled, mode, approvalMode]) => ({
  id,
  name,
  nameZh,
  enabled,
  mode,
  network: "open",
  approvalMode,
}));

const ROW: SessionRow = {
  sessionId: "session-1",
  projectId: "p",
  agentId: "a",
  provider: "prov",
  modelId: "m",
  workspace: "/w",
  approvalMode: "allow-all",
  title: null,
  lastActiveAt: "t",
  createdAt: "t",
};

describe("picking a Session's sandbox from the composer", () => {
  const settings: SandboxSettings = {
    mode: "workspace-write",
    network: "none",
    maskPaths: ["/secret"],
    writableTemp: false,
  };

  it("keeps the snapshot's mask paths and temp choice, and lays the picks over it", () => {
    const next = applySandboxPick(settings, { mode: "read-only" }, settings, false);
    expect(next).toEqual({ ...settings, mode: "read-only" });
    // Masked paths and a read-only temp are what no preset shows: the view says so.
    expect(sessionSandboxOf(next)).toEqual({
      mode: "read-only",
      network: "none",
      ...NO_BACKEND,
      advanced: true,
      // The masked paths need a backend that masks; none is mounted here.
      masksPaths: true,
    });
  });

  it("is advanced only while the policy holds what no preset shows, and carries the presets it is given", () => {
    expect(sessionSandboxOf({ mode: "workspace-write" }).advanced).toBeUndefined();
    expect(sessionSandboxOf({ mode: "workspace-write", writableTemp: false }).advanced).toBe(true);
    expect(sessionSandboxOf({ mode: "workspace-write", maskPaths: ["/k"] }).advanced).toBe(true);
    expect(sessionSandboxOf({ mode: "workspace-write" }).presets).toBeUndefined();
    const view = sessionSandboxOf({ mode: "read-only" }, [], [], DEFAULT_PRESETS as never);
    expect(view.presets).toEqual(DEFAULT_PRESETS);
  });

  it("says which levels the mounted backends can enforce, and none without a backend", () => {
    const policy: SandboxSettings = { mode: "danger-full-access" };
    expect(sessionSandboxOf(policy)).toEqual({
      mode: "danger-full-access",
      network: "open",
      ...NO_BACKEND,
    });
    // A filesystem-only backend (the DSH adaptor) confines, but cannot cut the network.
    expect(sessionSandboxOf(policy, ["fs-write"])).toEqual({
      mode: "danger-full-access",
      network: "open",
      confinementSupported: true,
      noNetworkSupported: false,
      localNetworkSupported: false,
      maskPathsSupported: false,
      unavailableBackends: [],
    });
  });

  it("names an enabled backend that failed its check, and leaves out one for another platform", async () => {
    const svc = new SandboxService([
      [
        "penguin-wsl",
        () => Promise.reject(new Error("the sandbox distro is not set up; run Set up")),
      ],
      // Another platform's backend declines: nothing is wrong with it here.
      ["penguin-seatbelt", () => null],
    ]);
    await svc.whenReady();
    const dimensions = [...new Set(svc.backends().flatMap((b) => b.dimensions))];
    expect(sessionSandboxOf({ mode: "danger-full-access" }, dimensions, svc.failures())).toEqual({
      mode: "danger-full-access",
      network: "open",
      ...NO_BACKEND,
      unavailableBackends: [
        { name: "penguin-wsl", reason: "the sandbox distro is not set up; run Set up" },
      ],
    });
  });
});

describe("the snapshot on the Session's row", () => {
  it("round-trips, updates in place, and reads as absent on a row from before the column", () => {
    const db = openDatabase(":memory:");
    try {
      const repo = wire(SessionsRepo, { db });
      repo.insert({ ...ROW, sandbox: { mode: "read-only", network: "none" } });
      expect(repo.findById("session-1")?.sandbox).toEqual({ mode: "read-only", network: "none" });
      repo.updateSandbox("session-1", { mode: "danger-full-access" });
      expect(repo.findById("session-1")?.sandbox).toEqual({ mode: "danger-full-access" });
      repo.insert({ ...ROW, sessionId: "session-legacy" });
      expect(repo.findById("session-legacy")?.sandbox).toBeNull();
    } finally {
      db.close();
    }
  });

  it("flags non-null corrupt snapshots without throwing in mapRow so healthy rows stay listable", () => {
    const db = openDatabase(":memory:");
    try {
      const repo = wire(SessionsRepo, { db });
      repo.insert({ ...ROW, sessionId: "session-good", sandbox: { mode: "read-only" } });
      repo.insert({ ...ROW, sessionId: "session-legacy" });
      const bad = [
        "",
        "{bad",
        '{"mode":"workspace-write","__proto__":{"x":1}}',
        JSON.stringify({ mode: "workspace-write", network: "open" }),
        JSON.stringify({ mode: "workspace-write", maskPaths: [123] }),
        JSON.stringify({ mode: "workspace-write", futureFlag: true }),
      ];
      bad.forEach((raw, i) => {
        const id = `session-corrupt-${i}`;
        repo.insert({ ...ROW, sessionId: id });
        db.prepare("UPDATE sessions SET sandbox = ? WHERE session_id = ?").run(raw, id);
        expect(repo.findById(id)).toMatchObject({ sandbox: null, sandboxInvalid: true });
        const stored = db
          .prepare("SELECT sandbox FROM sessions WHERE session_id = ?")
          .get(id) as { sandbox: unknown };
        expect(stored.sandbox).toBe(raw);
      });
      const listed = repo.listByAgent("p", "a");
      expect(listed.find((r) => r.sessionId === "session-good")).toMatchObject({
        sandbox: { mode: "read-only" },
      });
      expect(listed.find((r) => r.sessionId === "session-good")?.sandboxInvalid).toBeUndefined();
      expect(listed.find((r) => r.sessionId === "session-legacy")?.sandbox).toBeNull();
      expect(listed.find((r) => r.sessionId === "session-legacy")?.sandboxInvalid).toBeUndefined();
      expect(listed.filter((r) => r.sandboxInvalid)).toHaveLength(bad.length);
    } finally {
      db.close();
    }
  });

  it("grows the column on the swap path, so a pushed platform can write it", () => {
    const db = new sqlite.DatabaseSync(":memory:");
    try {
      db.exec(SCHEMA_SQL);
      db.exec("ALTER TABLE sessions DROP COLUMN sandbox");
      stampThrough(db, "2026-09-16-company-mode-desk-notices");
      migrate(db, { swapPath: true });
      const cols = db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[];
      expect(cols.some((c) => c.name === "sandbox")).toBe(true);
    } finally {
      db.close();
    }
  });
});

describe("confining under a Session's own policy", () => {
  it("a settings change does not reach a confiner bound to the Session's snapshot", async () => {
    const seen: string[] = [];
    const provider: SandboxProvider = {
      dimensions: ["fs-write", "network"],
      confine(argv, policy) {
        seen.push(`${policy.mode}/${policy.network ?? "open"}`);
        return {
          argv: ["runner", ...argv],
          enforcement: "full",
          denialSignatures: [],
          runnerFailureRules: [],
        };
      },
    };
    const svc = new SandboxService([["fake", provider]]);
    await svc.whenReady();
    let snapshot: SandboxSettings = { mode: "workspace-write", network: "none" };
    const sessionConfiner = svc.confinerFor(() => snapshot);
    const opts = { cwd: "/w", workspaceDir: "/w" };

    svc.configure({ mode: "danger-full-access" });
    expect(sessionConfiner(["true"], opts).argv[0]).toBe("runner");
    expect(seen).toEqual(["workspace-write/none"]);
    // The settings' own confiner follows the settings; the Session's does not.
    expect(svc.confiner()(["true"], opts).argv).toEqual(["true"]);

    snapshot = { mode: "danger-full-access" };
    expect(sessionConfiner(["true"], opts).argv).toEqual(["true"]);
  });
});
