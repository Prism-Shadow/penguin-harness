/**
 * What `mcp_search` finds, and how it shortens the schemas it shows.
 *
 * Ranking
 * - A few words of what is wanted find the tool, whatever its spelling: camel case, plural,
 *   another word form, the plural of an acronym, words that are only in a parameter, Chinese
 *   text down to a single character.
 * - A word in the name counts for more than any number of mentions in a description.
 * - Naming a tool, with its server or not, puts it first.
 * - A tool without any of the words is no match.
 *
 * Schemas
 * - A schema within the limit is shown as the server wrote it.
 * - A longer one keeps every parameter's name and type and what is required; a parameter called
 *   `title` or `description` is a parameter, not an annotation.
 * - What it says stays true: a condition or a `not` is whole or gone, and choices too many to
 *   show are told as a number.
 */
import { describe, expect, it } from "vitest";
import { compactSchema } from "../src/environment/mcp/schema-compaction.js";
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

describe("the shortened schema of a tool", () => {
  const long = "What this is for, told at length. ".repeat(20);
  const schema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    required: ["title", "target"],
    properties: {
      title: { type: "string", title: "Title", description: long },
      description: { type: "string", description: long },
      state: { type: ["string", "null"], enum: ["open", "closed"] },
      zone: { type: "string", enum: Array.from({ length: 400 }, (_, i) => `Zone/${i}`) },
      target: { $ref: "#/$defs/Target" },
      either: { anyOf: [{ type: "string" }, { type: "number" }] },
    },
    $defs: {
      Target: {
        type: "object",
        description: long,
        properties: { deep: { type: "object", properties: { deeper: { $ref: "#/$defs/Leaf" } } } },
      },
      Leaf: { type: "object", properties: { x: { type: "string", description: long } } },
      Unused: { type: "string", description: long },
    },
  };

  it("is the server's own while it fits", () => {
    expect(compactSchema(schema, 1_000_000)).toEqual({
      text: JSON.stringify(schema),
      shortened: false,
    });
  });

  it.each([7000, 2500, 700])(
    "keeps names, types and what is required within %i characters",
    (limit) => {
      const { text, shortened } = compactSchema(schema, limit)!;
      expect(shortened).toBe(true);
      expect(text.length).toBeLessThanOrEqual(limit);
      const short = JSON.parse(text) as typeof schema;
      expect(short.required).toEqual(["title", "target"]);
      expect(Object.keys(short.properties)).toEqual(Object.keys(schema.properties));
      expect(short.properties.title.type).toBe("string");
      expect(short.properties.description.type).toBe("string");
      expect(short.properties.state.enum).toEqual(["open", "closed"]);
      expect(short.properties.either).toMatchObject(
        limit === 700 ? { type: ["string", "number"] } : schema.properties.either,
      );
    },
  );

  it("leaves a condition whole or out, and tells the number of choices it doesn't show", () => {
    const strict = {
      ...schema,
      not: { required: ["state", "zone"] },
      if: { properties: { state: { const: "open" } } },
      then: { required: ["zone"] },
    };
    const whole = JSON.parse(compactSchema(strict, 7000)!.text) as Record<string, unknown>;
    expect(whole).toMatchObject({ not: strict.not, if: strict.if, then: strict.then });
    const { text } = compactSchema(strict, 2500)!;
    expect(text).not.toMatch(/"(?:not|if|then)":/);
    const { zone } = (JSON.parse(text) as { properties: Record<string, unknown> }).properties;
    expect(zone).toEqual({
      type: "string",
      description: 'one of 400 values, such as "Zone/0"',
    });
  });

  it("is nothing when not even the names fit", () => {
    expect(compactSchema(schema, 100)).toBeNull();
  });

  it("ends for definitions that refer to themselves or to nothing", () => {
    const circle = {
      ...props("a"),
      properties: { a: { $ref: "#/$defs/Node" }, b: { $ref: "#/$defs/toString" } },
      $defs: {
        Node: { type: "object", description: long, properties: { next: { $ref: "#/$defs/Node" } } },
      },
    };
    expect(JSON.parse(compactSchema(circle, 260)!.text)).toMatchObject({
      properties: { a: { type: "object" }, b: {} },
    });
  });
});
