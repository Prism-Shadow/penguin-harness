/**
 * What `mcp_search` finds.
 *
 * - A few words of what is wanted find the tool, whatever its spelling: camel case, plural,
 *   another word form, the plural of an acronym, words that are only in a parameter, Chinese
 *   text down to a single character.
 * - A word in the name counts for more than any number of mentions in a description.
 * - Naming a tool, with its server or not, puts it first.
 * - A tool without any of the words is no match.
 */
import { describe, expect, it } from "vitest";
import { rankTools } from "../src/environment/mcp/search.js";

const props = (...names: string[]) => ({
  type: "object",
  properties: Object.fromEntries(names.map((name) => [name, { type: "string" }])),
});
const tool = (
  name: string,
  description = "",
  inputSchema: object = props(),
  server = "github",
) => ({
  server,
  name,
  description,
  inputSchema: inputSchema as Record<string, unknown>,
});

const TOOLS = [
  tool("create_issue", "Create a new issue in a repository", props("owner", "repo", "title")),
  tool("list_pull_requests", "List pull requests in a repository", props("owner", "repo", "state")),
  tool("create_pull_request", "Open a new pull request", props("owner", "repo", "head", "base")),
  tool("getFileContents", "Get the contents of a file or a folder", props("path", "ref")),
  tool(
    "merge_branch",
    "Merge pull request: merges the pull request's branch, pull request pull request pull request",
  ),
  tool(
    "send",
    "Sends a message",
    {
      type: "object",
      properties: {
        target: {
          type: "object",
          properties: {
            channel: { type: "string", description: "Where it goes, such as #general" },
          },
        },
      },
    },
    "slack",
  ),
  tool("weather", "查询城市的天气预报", props("city"), "wetter"),
];
const find = (query: string, limit = 8) => rankTools(query, TOOLS, limit).map((t) => t.name);

describe("the ranking of tools", () => {
  it.each([
    ["list open pull requests", "list_pull_requests"],
    ["creating issues", "create_issue"],
    ["file content", "getFileContents"],
    ["post to a channel", "send"],
    ["slack", "send"],
    ["明天的天气", "weather"],
    ["查", "weather"],
  ])("finds the tool for %j", (query, name) => {
    expect(find(query)[0]).toBe(name);
  });

  it.each([
    ["list_vms", "VMs", "vms", "VM"],
    ["get_api", "APIs", "apis", "API"],
    ["open_pr", "PRs", "prs", "PR"],
    ["shorten_url", "URLs", "urls", "URL"],
    ["getGPUsInUse", "GPUs", "gpus", "gpu"],
    ["searchMovies", "movies", "movie", "Movie"],
  ])("finds %s by its noun, one or many, in capitals or not", (name, ...queries) => {
    const tools = [tool(name), tool("getUserIDs"), tool("send_mail")];
    for (const query of queries) {
      expect(rankTools(query, tools, 5).map((t) => t.name)).toEqual([name]);
    }
  });

  it("puts a word in the name above any number of mentions", () => {
    const hits = find("pull request");
    expect(hits.indexOf("merge_branch")).toBeGreaterThan(hits.indexOf("create_pull_request"));
    expect(hits.indexOf("merge_branch")).toBeGreaterThan(hits.indexOf("list_pull_requests"));
  });

  it.each(["merge_branch", "mcp__github__merge_branch", "Merge Branch"])(
    "puts the tool named by %j first",
    (query) => {
      expect(find(query)[0]).toBe("merge_branch");
    },
  );

  it("finds nothing for words no tool has, and keeps to the limit", () => {
    expect(find("kubernetes")).toEqual([]);
    expect(find("the of and")).toEqual([]);
    expect(find("repository", 2)).toHaveLength(2);
  });
});
