/**
 * The Codex driver.
 *
 * - Capabilities are what the wiring performs: traces always, hooks only when a manager was
 *   given, eval only with a probed backend.
 * - `traces.list` discovers the session from `sessions/YYYY/MM/DD`, and `traces.pull` reads it,
 *   normalizes it, captures a revision and returns the snapshot; a second pull is unchanged.
 * - An unknown session is `session_not_found`; the Skills root is `<codexHome>/skills`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveConfig } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { CodexDriver } from "../src/drivers/codex/driver.js";
import { createCodexHooks } from "../src/drivers/codex/hooks.js";
import { createEvalRunner } from "../src/drivers/codex/eval-runner.js";
import type { IsolationReport } from "../src/drivers/codex/eval.js";

const NO_ISOLATION: IsolationReport = { docker: false, bubblewrap: false, backend: null };
const dirs: string[] = [];
const dbs: AdapterDatabase[] = [];

afterEach(() => {
  for (const db of dbs.splice(0)) db.close();
  for (const dir of dirs.splice(0)) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // A Windows handle may linger; the directory is disposable.
    }
  }
});

function jsonLine(value: unknown): string {
  return `${JSON.stringify(value)}\n`;
}

function setup(options: { hooks?: boolean; evalRunner?: boolean } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "rsi-codex-driver-"));
  dirs.push(root);
  const codexHome = path.join(root, "codex");
  const day = path.join(codexHome, "sessions", "2026", "12", "02");
  mkdirSync(day, { recursive: true });
  writeFileSync(
    path.join(day, "rollout-s1.jsonl"),
    jsonLine({
      timestamp: "2026-12-02T00:00:00.000Z",
      type: "session_meta",
      payload: {
        id: "sess-1",
        cwd: "/proj/a",
        timestamp: "2026-12-02T00:00:00.000Z",
        cli_version: "0.173.0",
      },
    }) +
      jsonLine({
        timestamp: "2026-12-02T00:00:01.000Z",
        type: "event_msg",
        payload: { type: "user_message", message: "hello" },
      }) +
      jsonLine({
        timestamp: "2026-12-02T00:00:02.000Z",
        type: "event_msg",
        payload: { type: "agent_message", message: "hi" },
      }),
  );
  const config = resolveConfig({
    driver: "codex",
    codexHome,
    stateDir: path.join(root, "state"),
    sourceId: "src-codex",
  });
  const db = openAdapterDatabase(config.stateDir);
  dbs.push(db);
  const hooks = options.hooks
    ? createCodexHooks({
        db,
        sourceId: config.sourceId,
        stateDir: config.stateDir,
        codexHome,
        buildHandler: () => ({ command: "node shim", commandWindows: "node shim" }),
      })
    : undefined;
  const evalRunner = options.evalRunner
    ? createEvalRunner({
        db,
        sourceId: config.sourceId,
        stateDir: config.stateDir,
        backend: null,
      })
    : undefined;
  const driver = new CodexDriver({
    config,
    db,
    ...(hooks !== undefined ? { hooks } : {}),
    ...(evalRunner !== undefined ? { evalRunner } : {}),
    evalAvailable: false,
  });
  return { driver, config, db };
}

describe("codex driver", () => {
  it("reports only the capabilities it wires", () => {
    const plain = setup().driver.capabilities();
    expect(plain.traces).toEqual({ list: true, pull: true, push: true, source_replay: true });
    expect(plain.hooks).toEqual({ install: false, events: [] });
    expect(plain.eval.run).toBe(false);

    const wired = setup({ hooks: true, evalRunner: true }).driver.capabilities();
    expect(wired.hooks).toEqual({ install: true, events: ["Stop", "SessionEnd"] });
    // The runner exists but no isolation backend was probed.
    expect(wired.eval.run).toBe(false);
  });

  it("lists and pulls a session from its rollout", async () => {
    const { driver } = setup();
    const listed = await driver.listTraces({});
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]).toMatchObject({
      session_id: "sess-1",
      source_id: "src-codex",
      harness_type: "codex",
      workspace: "/proj/a",
    });

    const first = await driver.pullTrace({ session_id: "sess-1" }, () => 1);
    expect(first.snapshot.session_id).toBe("sess-1");
    expect(first.snapshot.harness_type).toBe("codex");
    expect(first.snapshot.records.length).toBeGreaterThan(0);
    expect(first.snapshot.revision).toBe(1);
    expect(first.snapshot.content_sha256).toMatch(/^[a-f0-9]{64}$/);

    const second = await driver.pullTrace({ session_id: "sess-1" }, () => 1);
    expect(second.snapshot.revision).toBe(1);
    expect(second.snapshot.content_sha256).toBe(first.snapshot.content_sha256);
  });

  it("refuses an unknown session", async () => {
    const { driver } = setup();
    await expect(driver.pullTrace({ session_id: "nope" }, () => 1)).rejects.toMatchObject({
      code: "session_not_found",
      status: 404,
    });
  });

  it("resolves the Skills root under CODEX_HOME", async () => {
    const { driver, config } = setup();
    await expect(driver.resolveSkillsDir("codex", "skills")).resolves.toBe(
      path.join(config.codexHome, "skills"),
    );
  });

  it("forwards skill evidence through pullTrace visibility filtering", async () => {
    const { driver, config } = setup();
    const day = path.join(config.codexHome, "sessions", "2026", "12", "02");
    writeFileSync(
      path.join(day, "rollout-skill-ev.jsonl"),
      jsonLine({
        timestamp: "2026-12-02T00:00:00.000Z",
        type: "session_meta",
        payload: {
          id: "sess-skill-ev",
          cwd: "/proj/skill",
          timestamp: "2026-12-02T00:00:00.000Z",
        },
      }) +
        jsonLine({
          timestamp: "2026-12-02T00:00:01.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "Use $driver-skill please." },
        }),
    );
    const pulled = await driver.pullTrace({ session_id: "sess-skill-ev" }, () => 1);
    expect(pulled.snapshot.visibility.skill_usage).toBe("partial");
    expect(pulled.snapshot.active_skills).toEqual(["driver-skill"]);
    expect(pulled.snapshot.skill_evidence).toEqual([
      {
        name: "driver-skill",
        layer: "used",
        method: "explicit_invocation",
        confidence: "heuristic",
      },
    ]);
    expect(pulled.snapshot.gaps).toEqual(
      expect.arrayContaining([{ domain: "skill_usage", reason: "heuristic_only" }]),
    );
  });
});
