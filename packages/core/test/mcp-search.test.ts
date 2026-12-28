/**
 * What `mcp_search` finds, how it shortens what it shows, and the list of servers it carries.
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
 *   `title` or `description` is a parameter, not an annotation; no reference is left dangling.
 * - What it says stays true: a `not` goes rather than forbid more, a condition rather than hold
 *   more often once something it checks was cut, and choices too many to show
 *   are told beside the parameter's own description.
 * - A reference no pointer can be made of is left as it is.
 *
 * Servers
 * - Every server has its line in the order configured; one without a description its name alone.
 * - A list that is too long shortens the long descriptions first and drops names last.
 */
import { describe, expect, it } from "vitest";
import { ROSTER_LIMIT, rosterText } from "../src/environment/mcp/roster.js";
import { compactSchema } from "../src/environment/mcp/schema-compaction.js";
import { schemaProblem } from "../src/environment/mcp/schema-check.js";
import { nearNames, rankTools } from "../src/environment/mcp/search.js";

const props = (...names: string[]) => ({
  type: "object",
  properties: Object.fromEntries(names.map((name) => [name, { type: "string" }])),
});
const objectOf = (properties: Record<string, object>) => ({ type: "object", properties });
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

  it("suggests the names a wrong one may have meant, the closest first", () => {
    const names = TOOLS.map((t) => t.name);
    expect(nearNames("list_pull_request", names)[0]).toBe("list_pull_requests");
    expect(nearNames("pullRequestsList", names)).toContain("list_pull_requests");
    expect(nearNames("zzz", names)).toEqual([]);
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

  it.each([5000, 2500, 1200, 700, 450])(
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
      expect(text).not.toContain("Unused");
      for (const [, name] of text.matchAll(/#\/\$defs\/(\w+)/g)) {
        expect(short.$defs).toHaveProperty(name!);
      }
    },
  );

  it("drops a `not`, which would forbid more once what it names is cut", () => {
    const wide = {
      type: "object",
      properties: {
        a: { type: "string" },
        b: { type: "string", description: long },
        c: { type: "object", properties: { d: { type: "string", not: { enum: ["x"] } } } },
      },
      not: { required: ["a", "b"] },
    };
    expect(JSON.parse(compactSchema(wide, 10_000)!.text)).toHaveProperty("not");
    for (const limit of [400, 200]) {
      const { text } = compactSchema(wide, limit)!;
      expect(text).not.toContain('"not"');
      expect(schemaProblem(JSON.parse(text) as object, { a: "1", b: "2" })).toBeUndefined();
    }
  });

  it("drops a condition once something in it was cut, and keeps one that is whole", () => {
    const when = (mode: object) => ({
      type: "object",
      properties: { mode: { type: "string" }, x: { type: "string", description: long } },
      if: { properties: { mode }, required: ["mode"] },
      then: { required: ["x"] },
      $defs: { mode: { enum: ["a"] } },
    });
    const short = (mode: object) => compactSchema(when(mode), 500)!.text;
    expect(JSON.parse(short({ const: "file", title: "Mode" }))).toMatchObject({
      if: { properties: { mode: { const: "file" } }, required: ["mode"] },
      then: { required: ["x"] },
    });
    const many = Array.from({ length: 40 }, (_, i) => `m${i}`);
    for (const mode of [{ enum: many }, { not: { const: "a" } }, { $ref: "#/$defs/mode" }]) {
      expect(schemaProblem(JSON.parse(short(mode)) as object, { mode: "other" })).toBeUndefined();
      expect(short(mode)).not.toMatch(/"(?:if|then)"/);
    }
  });

  it("tells of too many choices beside what the parameter says itself", () => {
    const { zone } = (
      JSON.parse(
        compactSchema(
          objectOf({
            zone: { ...schema.properties.zone, description: "Must be the account's own" },
          }),
          500,
        )!.text,
      ) as { properties: Record<string, { description: string }> }
    ).properties;
    expect(zone!.description).toMatch(
      /^Must be the account's own \(one of 400 values, such as "Zone/,
    );
    expect(zone).not.toHaveProperty("enum");
  });

  it.each(["100%", "toString", "a/b", "50~1"])("reads a definition called %j", (name) => {
    const definitions = {
      [name]: { type: "string" },
      other: { type: "string", description: long },
    };
    for (const spelled of [name, encodeURIComponent(name)]) {
      const ref = `#/$defs/${spelled.replaceAll("~", "~0").replaceAll("/", "~1")}`;
      const { text } = compactSchema(
        { ...objectOf({ p: { $ref: ref } }), $defs: definitions },
        300,
      )!;
      expect(Object.keys((JSON.parse(text) as { $defs: object }).$defs)).toEqual([name]);
    }
    // Named like something every object has, and defined nowhere.
    const dangling = {
      ...objectOf({ p: { $ref: "#/$defs/toString" } }),
      $defs: { x: { description: long } },
    };
    expect(compactSchema(dangling, 300)!.text).not.toContain('$defs":');
  });

  it("falls back to the required parameters, and to nothing when they don't fit either", () => {
    const wide = {
      ...props(...Array.from({ length: 300 }, (_, i) => `parameter_${i}`)),
      required: ["parameter_7"],
    };
    const { text } = compactSchema(wide, 300)!;
    expect(JSON.parse(text)).toMatchObject({
      required: ["parameter_7"],
      properties: { parameter_7: { type: "string" } },
      additionalProperties: true,
    });
    expect(compactSchema(wide, 20)).toBeNull();
  });
});

describe("the list of on-demand servers", () => {
  it("has a line per server, in order, by name alone without a description", () => {
    expect(rosterText([{ name: "b", description: "Issues" }, { name: "a" }])).toBe(
      "- b: Issues\n- a",
    );
  });

  it("shortens the long descriptions to one length and leaves the short ones", () => {
    const servers = Array.from({ length: 40 }, (_, i) => ({
      name: `server-${i}`,
      description: i === 3 ? "Short one" : "x".repeat(400),
    }));
    const lines = rosterText(servers).split("\n");
    expect(lines).toHaveLength(40);
    expect(lines.join("\n").length).toBeLessThanOrEqual(ROSTER_LIMIT);
    expect(lines.join("\n").length).toBeGreaterThan(ROSTER_LIMIT - 100);
    expect(lines[3]).toBe("- server-3: Short one");
    const lengths = lines.filter((_, i) => i !== 3).map((line) => line.split(": ")[1]!.length);
    expect(new Set(lengths).size).toBe(1);
    expect(rosterText(servers.slice(0, 2)).split("\n")[0]).toHaveLength(250);
  });

  it("drops names only when they alone are too long, and says how many", () => {
    const servers = Array.from({ length: 600 }, (_, i) => ({
      name: `server-${i}`,
      description: "d",
    }));
    const text = rosterText(servers);
    expect(text.length).toBeLessThanOrEqual(ROSTER_LIMIT);
    const lines = text.split("\n");
    expect(lines[0]).toBe("- server-0");
    expect(lines.at(-1)).toContain(`${600 - (lines.length - 1)} more`);
  });
});
