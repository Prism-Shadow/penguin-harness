/**
 * Turns at writing an Agent's system_config.yaml.
 *
 * - Two writers at once, of one copy of the module or of two, each find what the other wrote, also
 *   after one that failed; an uninstall, a kernel update and a reset are such writers.
 * - Whoever watches the data root hears which MCP servers a write adds before the file has them,
 *   and which it changed or removed after it. Added again is added; written again as it was is
 *   nothing. A refusal of the first leaves the file as it is; a failure of the second is logged
 *   without its message, and the write is done.
 * - A hand-written file with an empty entry, or one that is no YAML, stops nobody.
 * - Of two watchers the later one hears, and the earlier one again once that is gone.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse, stringify } from "yaml";
import {
  applyKernelUpdate,
  inSystemConfigTurn,
  resetSystemConfigToDefaults,
  systemConfigPath,
  uninstallMcpServer,
  watchMcpServers,
} from "../src/state/index.js";

const P = "p1";
const A = "a1";
let root: string;
let file: string;
const entry = (name: string, url = `https://${name}.example/mcp`) => ({ name, config: { url } });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-turn-"));
  file = systemConfigPath(root, P, A);
  await fs.mkdir(path.dirname(file), { recursive: true });
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

const config = (mcpServers: unknown[]) => stringify({ name: "n", tools: { mcpServers } });
const save = (mcpServers: unknown[]) => fs.writeFile(file, config(mcpServers));
const names = async () =>
  (
    parse(await fs.readFile(file, "utf8")) as { tools: { mcpServers: { name: string }[] } }
  ).tools.mcpServers
    .map((server) => server.name)
    .join();

describe("turns", () => {
  /** Adds a server to whatever the file has. */
  const add = (turn: typeof inSystemConfigTurn, name: string) =>
    turn(root, P, A, async (file) => {
      const doc = parse(await file.read()) as { tools: { mcpServers: unknown[] } };
      doc.tools.mcpServers.push(entry(name));
      await file.write(stringify(doc));
    });

  it("two copies of the module share them", async () => {
    vi.resetModules();
    const other = await import("../src/state/system-config-turn.js");
    expect(other.inSystemConfigTurn).not.toBe(inSystemConfigTurn);
    await save([]);
    await Promise.all([
      add(inSystemConfigTurn, "a"),
      add(other.inSystemConfigTurn, "b"),
      add(inSystemConfigTurn, "c"),
    ]);
    expect(await names()).toBe("a,b,c");
  });

  it("the settings, an uninstall, a kernel update and a failure lose nothing of each other", async () => {
    await save([entry("a"), entry("b")]);
    const failed = inSystemConfigTurn(root, P, A, async () => {
      throw new Error("no");
    });
    const all = Promise.all([
      add(inSystemConfigTurn, "c"),
      uninstallMcpServer(root, P, A, "a"),
      applyKernelUpdate(root, P, A),
      add(inSystemConfigTurn, "d"),
    ]);
    await expect(failed).rejects.toThrow("no");
    await all;
    expect(await names()).toBe("b,c,d");
    expect(parse(await fs.readFile(file, "utf8"))).toHaveProperty("kernel_version");
  });
});

describe("who watches the MCP servers", () => {
  let heard: string[];
  let stop: () => void;
  beforeEach(() => {
    heard = [];
    stop = watchMcpServers(root, {
      adding: async (projectId, agentId, added) =>
        void heard.push(`${projectId}/${agentId} adding ${added.join()} to ${await names()}`),
      edited: async (_projectId, _agentId, edited) =>
        void heard.push(`edited ${edited.join()}, now ${await names()}`),
    });
  });
  afterEach(() => stop());
  const write = (mcpServers: unknown[]) =>
    inSystemConfigTurn(root, P, A, (file) => file.write(config(mcpServers)));

  it("hears of what a write adds before it, and of what it changed or removed after it", async () => {
    await save([entry("a"), entry("b"), entry("c")]);
    await write([entry("d"), entry("b", "https://moved.example/"), entry("a")]);
    expect(heard).toEqual(["p1/a1 adding d to a,b,c", "edited b,c, now d,b,a"]);
    heard.length = 0;
    await write([entry("a"), { config: entry("b").config, name: "b" }]);
    await write([entry("b"), entry("a")]);
    expect(heard).toEqual(["edited d,b, now a,b"]);
  });

  it("hears of a reset, whatever a person wrote into the file", async () => {
    await save([null, 7, {}, entry("a")]);
    await resetSystemConfigToDefaults(root, P, A);
    expect(heard).toEqual(["edited a, now "]);
    await fs.writeFile(file, "tools: [");
    heard.length = 0;
    await inSystemConfigTurn(root, P, A, (file) => file.write(config([])));
    expect(heard).toEqual([]);
  });

  it("doesn't undo or fail a write that has landed", async () => {
    await save([entry("a")]);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stopLater = watchMcpServers(root, {
      adding: () => {},
      edited: async () => {
        throw Object.assign(new Error("near KEY=hunter2"), { code: "ERR_X" });
      },
    });
    try {
      await write([]);
      expect(await names()).toBe("");
      expect(warned.mock.calls).toEqual([[expect.stringMatching(/p1\/a1.* a .*ERR_X/)]]);
      expect(JSON.stringify(warned.mock.calls)).not.toContain("hunter2");
    } finally {
      stopLater();
      warned.mockRestore();
    }
  });

  it("can keep the file as it is", async () => {
    await save([]);
    const stopLater = watchMcpServers(root, {
      adding: () => {
        throw new Error("no sign-out");
      },
      edited: () => {},
    });
    await expect(write([entry("a")])).rejects.toThrow("no sign-out");
    expect(await names()).toBe("");
    stopLater();
    await write([entry("a")]);
    expect(heard).toEqual(["p1/a1 adding a to "]);
  });
});
