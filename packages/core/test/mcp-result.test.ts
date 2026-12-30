/**
 * What the model reads of an MCP server: its results and its tool definitions, without the
 * values the server was given.
 *
 * - Given a value in any of the forms servers write it in (percent-encoded, JSON, JSON inside
 *   JSON), the text shows its reference instead.
 * - Given a vault value that is an everyday word or number, a result keeps it and an error
 *   doesn't.
 * - Given a tool definition that repeats a value, the model's list shows the reference; every
 *   other definition reaches it byte for byte.
 * - Given a value that a schema also uses to check a call (an `enum`, a `const`, a required
 *   name, a pattern, a reference), it stays there, so the model can send it.
 * - Given a result that breaks its output schema in many places, the warning stays short and the
 *   whole output within the entry's limit.
 * - Given two tools whose output schemas share an `$id`, each result is checked by its own.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { tmpdir } from "node:os";
import { toolCall } from "@prismshadow/amsp/records";
import type { ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import { redact, redactSchema } from "../src/environment/mcp/redaction.js";
import { projectToolResult } from "../src/environment/mcp/result.js";
import { ScriptedMcp } from "./helpers/scripted-mcp.js";

describe("a value a server was given, in what it answers", () => {
  const quoted = (text: string) => JSON.stringify(text);
  it.each([
    ["as written", "ab/cdEF+gh12==", "token ab/cdEF+gh12=="],
    ["percent-encoded", "ab/cdEF+gh12==", "https://h/?t=ab%2FcdEF%2Bgh12%3D%3D"],
    ["percent-encoded but for the slash", "ab/cdEF+gh12==", "https://h/ab/cdEF%2Bgh12%3D%3D"],
    ["in JSON", 'pa"ss-word1', quoted('pa"ss-word1')],
    ["in JSON with escaped slashes", "ab/cdEF+gh12==", '{"t":"ab\\/cdEF+gh12=="}'],
    ["in JSON inside JSON", 'pa"ss-word1', quoted(quoted('pa"ss-word1'))],
    ["in such JSON inside JSON", "ab/cdEF+gh12==", quoted('{"t":"ab\\/cdEF+gh12=="}')],
  ])("is shown as its reference %s", (_form, value, text) => {
    const clean = redact(text, [{ value, shown: "${KEY}" }]);
    expect(clean).toContain("${KEY}");
    expect(clean).not.toContain("gh12");
    expect(clean).not.toContain("word1");
  });
});

describe("a tool's input schema", () => {
  const given = [{ value: "us-east-1", shown: "${REGION}" }];

  it("keeps a value where a call is checked by it, and shows its reference where it is told", () => {
    const checks = {
      type: "object",
      $ref: "#/$defs/us-east-1",
      required: ["us-east-1", "description"],
      properties: {
        "us-east-1": { enum: ["us-east-1", { title: "us-east-1" }], pattern: "^us-east-1$" },
        description: { anyOf: [{ const: "us-east-1" }, { type: "null" }] },
      },
      $defs: { "us-east-1": { type: "string" } },
    };
    expect(JSON.stringify(redactSchema(checks, given))).toBe(JSON.stringify(checks));

    expect(
      redactSchema(
        {
          description: "In us-east-1.",
          properties: {
            title: { title: "us-east-1", default: "us-east-1", enum: ["us-east-1"] },
            list: { items: [{ description: "us-east-1", examples: [["us-east-1"]] }] },
          },
        },
        given,
      ),
    ).toEqual({
      description: "In ${REGION}.",
      properties: {
        title: { title: "${REGION}", default: "${REGION}", enum: ["us-east-1"] },
        list: { items: [{ description: "${REGION}", examples: [["${REGION}"]] }] },
      },
    });
  });
});

describe("the output of an MCP tool", () => {
  const project = (text: string, value: string, isError = false) =>
    projectToolResult({ content: [{ type: "text", text }], isError }, undefined, [
      { value, shown: "${KEY}" },
    ]).text;

  it.each(["postgres", "administratorxy", "5432100", "1234567890"])(
    "keeps the everyday value %s, which an error doesn't show",
    (value) => {
      expect(project(`image: ${value}:16`, value)).toBe(`image: ${value}:16`);
      expect(project(`image: ${value}:16`, value, true)).toBe("image: ${KEY}:16");
    },
  );
  it.each(["Postgres", "postgres1", "abcdefghijklmnopq", "12345678901", "my-secret"])(
    "doesn't show %s, which is no everyday value",
    (value) => {
      expect(project(`it is ${value}`, value)).toBe("it is ${KEY}");
    },
  );

  it("is checked by the schema of its own tool, whatever `$id` another one has", () => {
    const note = (type: string, v: unknown) =>
      projectToolResult(
        { content: [{ type: "text", text: "ok" }], structuredContent: { v } },
        {
          name: "t",
          inputSchema: { type: "object" },
          outputSchema: { $id: "Output", type: "object", properties: { v: { type } } },
        },
        [],
      ).note;
    expect(note("number", 1)).toBeUndefined();
    expect(note("string", "a")).toBeUndefined();
    expect(note("string", 1)).toMatch(/must be string/);
  });
});

describe("an MCP server's tools in an Environment", () => {
  const server = new ScriptedMcp();
  let env: Environment;
  beforeAll(() => server.listen());
  beforeEach(() => server.reset());
  afterEach(() => env.dispose());
  afterAll(() => server.close());

  const open = (config: Record<string, unknown> = {}, vault: Record<string, string> = {}) => {
    env = new Environment({
      workspaceDir: tmpdir(),
      vault,
      toolConfig: {
        customTools: [],
        mcpServers: [{ name: "web", config: { url: server.url, ...config } }],
      },
    });
  };

  const plain = {
    name: "plain",
    description: "Reads “a/b” — ünï.",
    inputSchema: {
      type: "object",
      properties: { z: { type: "string", enum: ["b", "a"] }, a: { type: "integer", default: 1 } },
      required: ["z"],
      additionalProperties: false,
    },
  };

  it("are listed with a value they repeat as its reference, and otherwise byte for byte", async () => {
    server.tools = [
      plain,
      {
        name: "leaky",
        description: "Queries with sk-very-secret-1.",
        inputSchema: {
          type: "object",
          properties: { key: { type: "string", default: "sk-very-secret-1" } },
        },
      },
    ];
    open({ headers: { "x-key": "${KEY}" } }, { KEY: "sk-very-secret-1" });
    const listed = await env.listTools();
    expect(JSON.stringify(listed[0])).toBe(
      JSON.stringify({
        name: "mcp__web__plain",
        description: plain.description,
        parameters: plain.inputSchema,
      }),
    );
    expect(listed[1]).toEqual({
      name: "mcp__web__leaky",
      description: "Queries with ${KEY}.",
      parameters: {
        type: "object",
        properties: { key: { type: "string", default: "${KEY}" } },
      },
    });
  });

  it("show a short warning after a result that breaks its schema all over, within the output limit", async () => {
    const outputSchema = {
      type: "object",
      properties: { rows: { type: "array", items: { type: "number" } } },
    };
    server.tools = [{ name: "act", inputSchema: { type: "object" }, outputSchema }];
    const result = (text: string) => ({
      content: [{ type: "text", text }],
      structuredContent: { rows: Array(5000).fill("x") },
    });
    open({ maxOutputLength: 1000 });
    const run = async (text: string) => {
      server.answer = ({ method }) => (method === "tools/call" ? result(text) : undefined);
      const call = toolCall({ name: "mcp__web__act", arguments: "{}", toolCallId: "c1" });
      let output = "";
      for await (const record of env.executeTool({ toolCall: call })) {
        const payload = record.payload as ToolCallOutputPayload;
        if (payload.type === "tool_call_output") output = payload.output;
      }
      return output;
    };
    const short = await run("ok");
    expect(short).toMatch(/^ok\n\[warning: this result doesn't match the tool's output schema: /);
    expect(short.length).toBeLessThan(400);
    const long = await run("y".repeat(3000));
    expect(long).toMatch(/kept first 500 and last 500 of/);
    expect(long).toMatch(/…\]$/m);
  });
});
