/**
 * One change to an Agent's list of MCP servers, against a list that somebody else changes too.
 *
 * - Adding, replacing and removing touch their own entry; every other one stays as and where it is.
 * - An entry is found by what it was, whatever the order of its keys. One that is not that any more
 *   is not overwritten or removed, and a taken name is not taken twice.
 * - A list that holds the change already is done: the answer to an earlier save was lost, or somebody
 *   else did the same.
 * - A list that changed between the read and the write is read again and the change made to it, a
 *   few times and not for ever; a refusal then is one too.
 */
import { describe, expect, it } from "vitest";
import type { MCPServerConfig } from "@prismshadow/penguin-core/interfaces";
import {
  applyMcpChange,
  saveMcpChange,
  type McpServerChange,
} from "@prismshadow/penguin-library-agent/web/agents/mcp-servers-change";

const entry = (name: string, path = "mcp"): MCPServerConfig => ({
  name,
  config: { transport: "http", url: `https://${name}.example/${path}` },
});
const a = entry("a");
const b = entry("b");
const c = entry("c");

describe("applyMcpChange", () => {
  it.each<[string, McpServerChange, MCPServerConfig[]]>([
    ["adds at the end", { kind: "add", server: c }, [a, b, c]],
    [
      "replaces in place",
      { kind: "replace", was: a, server: entry("a", "v2") },
      [entry("a", "v2"), b],
    ],
    ["renames in place", { kind: "replace", was: a, server: c }, [c, b]],
    ["removes", { kind: "remove", was: a }, [b]],
    [
      "finds an entry whose keys come in another order",
      { kind: "remove", was: { config: { url: a.config["url"], transport: "http" }, name: "a" } },
      [b],
    ],
  ])("%s", (_name, change, servers) => {
    expect(applyMcpChange([a, b], change)).toEqual({ ok: true, servers });
  });

  it.each<[string, McpServerChange, string]>([
    [
      "replace one that was changed",
      { kind: "replace", was: entry("a", "v0"), server: c },
      "changed",
    ],
    ["remove one that was changed", { kind: "remove", was: entry("a", "v0") }, "changed"],
    ["remove one a plugin took over", { kind: "remove", was: { ...a, plugin: "p" } }, "changed"],
    ["replace one that is gone", { kind: "replace", was: c, server: c }, "gone"],
    ["add a name twice", { kind: "add", server: entry("a", "v2") }, "name_taken"],
    ["rename to a taken name", { kind: "replace", was: a, server: entry("b", "v2") }, "name_taken"],
  ])("does not %s", (_name, change, refusal) => {
    expect(applyMcpChange([a, b], change)).toEqual({ ok: false, refusal });
  });
});

describe("saveMcpChange", () => {
  it.each<[string, McpServerChange, MCPServerConfig[]]>([
    ["add", { kind: "add", server: b }, [a, b]],
    ["replace", { kind: "replace", was: a, server: entry("a", "v2") }, [entry("a", "v2")]],
    ["rename", { kind: "replace", was: a, server: b }, [b]],
    ["remove", { kind: "remove", was: a }, []],
  ])(
    "a save repeated because the answer to it was lost is done: %s",
    async (_name, change, now) => {
      let stored = [a];
      let writes = 0;
      const io = {
        read: async () => stored,
        write: async (servers: MCPServerConfig[]): Promise<MCPServerConfig[]> => {
          stored = servers;
          writes += 1;
          throw new Error("the connection broke");
        },
      };
      await expect(saveMcpChange(io, change)).rejects.toThrow("the connection broke");
      expect(await saveMcpChange(io, change)).toEqual({ servers: now });
      expect([stored, writes]).toEqual([now, 1]);
    },
  );

  /** A list that somebody else changes before each of the first writes. */
  function list(start: MCPServerConfig[], others: MCPServerConfig[][]) {
    const kept = { servers: start, writes: 0 };
    return {
      kept,
      read: async () => kept.servers,
      write: async (servers: MCPServerConfig[], was: MCPServerConfig[]) => {
        kept.writes += 1;
        const other = others.shift();
        if (other !== undefined) kept.servers = other;
        if (kept.servers !== was) return null;
        return (kept.servers = servers);
      },
    };
  }

  it("makes the change to what somebody else wrote meanwhile", async () => {
    const io = list([a], [[a, b]]);
    expect(await saveMcpChange(io, { kind: "add", server: c })).toEqual({ servers: [a, b, c] });
    expect(io.kept.writes).toBe(2);
  });

  it("refuses where they changed the very entry", async () => {
    const io = list([a], [[entry("a", "v2")]]);
    expect(await saveMcpChange(io, { kind: "remove", was: a })).toEqual({
      servers: [entry("a", "v2")],
      refusal: "changed",
    });
  });

  it("gives up on a list that never holds still", async () => {
    const io = list(
      [a],
      Array.from({ length: 20 }, () => [a]),
    );
    expect(await saveMcpChange(io, { kind: "add", server: c })).toBeNull();
    expect(io.kept.servers).toEqual([a]);
  });
});
