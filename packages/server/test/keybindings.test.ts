/**
 * The account's keyboard shortcut overrides, stored under `ui_prefs.keybindings`, through the
 * real `PUT /api/me/prefs`: a rejected write stores nothing, and an accepted one round-trips
 * through GET without disturbing the other preferences merged into the same object. The
 * validator's own shape cases live in library/setting (keybindings.test.ts there).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("PUT /api/me/prefs keybindings", () => {
  let t: TestApp;
  let api: ReturnType<typeof apiClient>;

  beforeEach(async () => {
    t = await createTestApp();
    const { cookie } = await provisionUser(t.app, "kira");
    api = apiClient(t.app, cookie);
  });
  afterEach(async () => {
    await t.cleanup();
  });

  const readPrefs = async (): Promise<Record<string, unknown>> => {
    const body = (await (await api.get("/api/me/prefs")).json()) as {
      prefs: Record<string, unknown>;
    };
    return body.prefs;
  };

  it("round-trips a valid document and leaves the other preferences alone", async () => {
    await api.put("/api/me/prefs", { lastProjectId: "default_project" });
    const doc = { v: 1, linux: { "terminal.close": "Mod+Alt+KeyW", "editor.save": null } };
    const res = await api.put("/api/me/prefs", { keybindings: doc });
    expect(res.status).toBe(200);
    expect(await readPrefs()).toEqual({ lastProjectId: "default_project", keybindings: doc });
  });

  it("stores nothing from a request whose document is invalid", async () => {
    await api.put("/api/me/prefs", { keybindings: { v: 1, linux: { "editor.save": null } } });
    const res = await api.put("/api/me/prefs", {
      lastProjectId: "other",
      keybindings: { v: 1, linux: { "editor.save": "Cmd-S" } },
    });
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("invalid_keybindings");
    const prefs = await readPrefs();
    expect(prefs.keybindings).toEqual({ v: 1, linux: { "editor.save": null } });
    expect(prefs.lastProjectId).toBeUndefined();
  });

  it("is per user", async () => {
    await api.put("/api/me/prefs", { keybindings: { v: 1, mac: { "editor.save": null } } });
    const other = apiClient(t.app, (await provisionUser(t.app, "liam")).cookie);
    const theirs = (await (await other.get("/api/me/prefs")).json()) as { prefs: object };
    expect(theirs.prefs).toEqual({});
  });
});
