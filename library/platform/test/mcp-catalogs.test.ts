/**
 * What the server remembers of the tools of on-demand MCP servers.
 *
 * - A catalog is found again by the same Agent, server and identity, and by no other.
 * - A catalog under a new identity takes the place of the old one.
 * - A forgotten server is unknown; the Agent's others stay.
 * - What a reader does to a catalog changes nothing for the next one.
 * - A catalog is good for half an hour from when it was written, however often it is read.
 * - A catalog that is too large or empty isn't kept, and neither is the older one it replaced.
 * - Of too many catalogs, or too much of them, the ones used longest ago go.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { McpCatalogsService } from "../src/mcp-catalogs.js";

const agent = { projectId: "p", agentId: "a" };
const tools = (name: string, description = "") => [
  { name, description, inputSchema: { type: "object" } },
];

describe("the catalogs of on-demand MCP servers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("are found by the same Agent, server and identity only", () => {
    const catalogs = new McpCatalogsService();
    catalogs.of(agent).write("github", "h1", tools("list"));
    expect(catalogs.of({ ...agent }).read("github", "h1")).toEqual(tools("list"));
    expect(catalogs.of(agent).read("github", "h2")).toBeUndefined();
    expect(catalogs.of(agent).read("gitlab", "h1")).toBeUndefined();
    expect(catalogs.of({ ...agent, agentId: "b" }).read("github", "h1")).toBeUndefined();
    expect(catalogs.of({ ...agent, projectId: "q" }).read("github", "h1")).toBeUndefined();
  });

  it("give way to the one of a new identity", () => {
    const store = new McpCatalogsService().of(agent);
    store.write("github", "h1", tools("old"));
    store.write("github", "h2", tools("new"));
    expect(store.read("github", "h1")).toBeUndefined();
    expect(store.read("github", "h2")).toEqual(tools("new"));
  });

  it("are gone once forgotten", () => {
    const catalogs = new McpCatalogsService();
    const store = catalogs.of(agent);
    store.write("github", "h1", tools("list"));
    store.write("mail", "h1", tools("send"));
    catalogs.forget(agent, "github");
    expect(store.read("github", "h1")).toBeUndefined();
    expect(store.read("mail", "h1")).toEqual(tools("send"));
  });

  it("belong to nobody who read them", () => {
    const store = new McpCatalogsService().of(agent);
    store.write("github", "h1", tools("list"));
    Object.assign(store.read("github", "h1")![0]!, { name: "changed" });
    expect(store.read("github", "h1")).toEqual(tools("list"));
  });

  it("aren't kept when they are too large", () => {
    const store = new McpCatalogsService().of(agent);
    store.write("github", "h1", tools("list"));
    store.write("github", "h1", tools("list", "x".repeat(2_000_001)));
    expect(store.read("github", "h1")).toBeUndefined();
  });

  it("aren't kept when they are empty, nor is what was there before", () => {
    const store = new McpCatalogsService().of(agent);
    store.write("github", "h1", tools("list"));
    store.write("github", "h1", []);
    expect(store.read("github", "h1")).toBeUndefined();
  });

  it("are too old after half an hour, however often they are read", () => {
    vi.useFakeTimers();
    const store = new McpCatalogsService().of(agent);
    store.write("github", "h1", tools("list"));
    for (const minutes of [15, 14]) {
      vi.advanceTimersByTime(minutes * 60_000);
      expect(store.read("github", "h1")).toEqual(tools("list"));
    }
    vi.advanceTimersByTime(60_000);
    expect(store.read("github", "h1")).toBeUndefined();
    store.write("github", "h1", tools("list"));
    expect(store.read("github", "h1")).toBeDefined();
  });

  it("stay within some 32 MB in all, those used last", () => {
    const store = new McpCatalogsService().of(agent);
    const large = tools("list", "x".repeat(1_900_000));
    // Written over again, a catalog counts once.
    for (let i = 0; i < 40; i += 1) store.write("again", "h", large);
    for (let i = 0; i < 15; i += 1) store.write(`s${i}`, "h", large);
    const kept = () =>
      ["again", ...Array.from({ length: 17 }, (_, i) => `s${i}`)].filter((name) =>
        store.read(name, "h"),
      );
    expect(kept()).toHaveLength(16);
    store.write("s15", "h", large);
    expect(kept()).not.toContain("again");
    expect(kept()).toHaveLength(16);
  });

  it("drop the one used longest ago when there are too many", () => {
    const store = new McpCatalogsService().of(agent);
    for (let i = 0; i < 200; i += 1) store.write(`s${i}`, "h", tools("t"));
    store.read("s0", "h");
    store.write("s200", "h", tools("t"));
    expect(store.read("s0", "h")).toBeDefined();
    expect(store.read("s1", "h")).toBeUndefined();
  });
});
