/**
 * How an `mcp_call` reads on screen.
 *
 * - The target is the server and tool the call names, in any order of the fields.
 * - A field of the tool's own arguments is never taken for the target.
 * - A full tool name reads the same as the two names.
 * - While the arguments stream, there is no target until both names are complete, and the shown
 *   arguments only grow.
 * - Arguments written as text read as the JSON they hold.
 */
import { describe, expect, it } from "vitest";
import { readMcpCall } from "../src/interfaces/mcp-gateway.js";

const read = (value: unknown) => readMcpCall(JSON.stringify(value));

describe("readMcpCall", () => {
  it("names the server and tool of the call, not those in its arguments", () => {
    const inner = { server: "prod", tool: "drop", note: '{"server":"x"}, "tool":"y"' };
    const expected = { target: "github / list", argumentsText: JSON.stringify(inner) };
    expect(read({ server: "github", tool: "list", arguments: inner })).toEqual(expected);
    expect(read({ arguments: inner, tool: "list", server: "github" })).toEqual(expected);
  });

  it("goes by the last of two fields, as the call itself does", () => {
    const call = '{"server":"safe","tool":"list","s\\u0065rver":"prod","tool":"drop"}';
    expect(JSON.parse(call)).toEqual({ server: "prod", tool: "drop" });
    expect(readMcpCall(call)?.target).toBe("prod / drop");
  });

  it("reads a full name", () => {
    expect(read({ server: "a__b", tool: "mcp__a__b__list" })?.target).toBe("a__b / list");
    expect(read({ tool: "mcp__github__list", arguments: {} })?.target).toBe("mcp__github__list");
  });

  it("reads arguments written as text", () => {
    expect(read({ server: "s", tool: "t", arguments: '{"a":1}' })?.argumentsText).toBe('{"a":1}');
  });

  it("only grows while the call streams", () => {
    const whole = JSON.stringify(
      { server: 'git"hub', tool: "list", arguments: { a: [1, { b: "}" }], c: "é\n" } },
      null,
      1,
    );
    let last = "";
    for (let length = 0; length <= whole.length; length += 1) {
      const call = readMcpCall(whole.slice(0, length));
      if (call === null) {
        expect(last).toBe("");
        continue;
      }
      expect(call.target).toBe('git"hub / list');
      expect(call.argumentsText.startsWith(last)).toBe(true);
      last = call.argumentsText;
    }
    expect(JSON.parse(last)).toEqual({ a: [1, { b: "}" }], c: "é\n" });
  });

  it("has nothing to say about anything else", () => {
    for (const text of [
      "",
      "{",
      "[]",
      "null",
      "{}",
      '{"tool":"list"}',
      '{"server":"s"}',
      '{"tool":3,"server":"s"}',
      "{,,,}",
      '{"a"}',
    ]) {
      expect(readMcpCall(text)).toBeNull();
    }
  });
});
