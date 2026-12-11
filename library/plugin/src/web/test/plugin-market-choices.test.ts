/**
 * The market's choices that need no page (library/plugin/src/web/market-action.ts,
 * install-history.ts): the one action a row offers by its plugin's state, where the install guide
 * starts, and which Agent Open opens with.
 *
 * - A row offers Install for a plugin no Agent has, Open once an Agent has it, Installed for a
 *   server module that runs and nothing an Agent takes, the install's step while it runs and
 *   nothing until the Agents' lists answer; a member's Install on a server-only package is held.
 * - The guide starts on the Agents the last install went to that can still take the plugin, else
 *   on the current Agent, else on the first Agent that can.
 * - Open opens with the Agent this browser saw take the plugin most recently, else the current
 *   Agent, else the first that has it; a record that does not parse reads as none.
 */
import { describe, expect, it } from "vitest";
import { marketAction } from "@prismshadow/penguin-library-plugin/web/market-action";
import {
  defaultLocation,
  openingTarget,
  readInstallHistory,
  recordInstall,
} from "@prismshadow/penguin-library-plugin/web/install-history";

const base = {
  pending: false,
  busy: false,
  agentContent: true,
  usedBy: 0,
  moduleRunning: false,
  memberHeld: false,
};

/** A storage of its own per test, the browser's localStorage shape. */
const memory = () => {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
};

describe("a market row's one action", () => {
  it("is Install for a plugin no Agent has, and Open once one has it", () => {
    expect(marketAction(base)).toEqual({ kind: "install", held: false });
    expect(marketAction({ ...base, usedBy: 2 })).toEqual({ kind: "open" });
  });

  it("is Installed for a running server module with nothing for an Agent, else Install", () => {
    const module = { ...base, agentContent: false };
    expect(marketAction({ ...module, moduleRunning: true })).toEqual({ kind: "installed" });
    expect(marketAction(module)).toEqual({ kind: "install", held: false });
    expect(marketAction({ ...module, memberHeld: true })).toEqual({ kind: "install", held: true });
  });

  it("follows a running install first, and waits while the Agents' lists are still coming", () => {
    expect(marketAction({ ...base, busy: true, usedBy: 1 })).toEqual({ kind: "busy" });
    expect(marketAction({ ...base, pending: true })).toEqual({ kind: "pending" });
  });
});

describe("where the install guide starts", () => {
  it("is the General Agent alone when it can take the plugin, whatever was used last", () => {
    const storage = memory();
    recordInstall("p", "charts", ["c"], 10, storage);
    const history = readInstallHistory("p", storage);
    expect(defaultLocation(history, ["a", "general", "c"], "a", "general")).toBe("general");
  });

  it("is the current Agent without a General Agent that can take it, else the last install's", () => {
    const storage = memory();
    recordInstall("p", "charts", ["c", "a"], 10, storage);
    const history = readInstallHistory("p", storage);
    // The General Agent has the plugin already: the Agent last in use.
    expect(defaultLocation(history, ["a", "b", "c"], "b", "general")).toBe("b");
    // No current Agent that can take it: the first the last install went to.
    expect(defaultLocation(history, ["a", "b", "c"], "x", undefined)).toBe("c");
  });

  it("is the first Agent that can take it without any of those, and none without Agents", () => {
    const none = readInstallHistory("p", memory());
    expect(defaultLocation(none, ["a", "c"], "b", "general")).toBe("a");
    expect(defaultLocation(none, [], "b", "general")).toBeNull();
  });
});

describe("which Agent Open opens with", () => {
  it("is the one that took the plugin most recently, else the current one, else the first", () => {
    const storage = memory();
    recordInstall("p", "charts", ["a"], 10, storage);
    recordInstall("p", "charts", ["c"], 20, storage);
    recordInstall("p", "notes", ["a"], 30, storage);
    const history = readInstallHistory("p", storage);
    expect(openingTarget(history, "charts", ["a", "b", "c"], "b")).toBe("c");
    // `c` no longer has it: the next most recent.
    expect(openingTarget(history, "charts", ["a", "b"], "b")).toBe("a");
    expect(openingTarget(history, "tidy", ["a", "b"], "b")).toBe("b");
    expect(openingTarget(history, "tidy", ["a", "c"], "b")).toBe("a");
    expect(openingTarget(history, "tidy", [], "b")).toBeNull();
  });

  it("reads a record that does not parse as no record", () => {
    const storage = memory();
    storage.setItem("penguin.pluginInstalls.p", "{not json");
    expect(readInstallHistory("p", storage)).toEqual({ plugins: {}, last: null });
  });
});
