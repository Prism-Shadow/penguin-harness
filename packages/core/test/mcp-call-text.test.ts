/**
 * How an `mcp_call` reads on screen, and is approved.
 *
 * - The target is the server and tool the call names; a field of the tool's own arguments is
 *   never taken for it, and of two fields of one name the last counts, as in the call itself.
 * - A full tool name reads the same as the short one; arguments written as text read as the JSON
 *   they hold.
 * - There is nothing to read while the arguments stream, or in a call that can't run.
 */
import { expect, it } from "vitest";
import { readMcpCall } from "../src/interfaces/mcp-gateway.js";

it("names the server and tool of the call, not those in its arguments", () => {
  const inner = { server: "prod", tool: "drop", note: '{"server":"x"}, "tool":"y"' };
  expect(readMcpCall(JSON.stringify({ arguments: inner, tool: "list", server: "github" }))).toEqual(
    { target: "github / list", argumentsText: JSON.stringify(inner) },
  );
  const twice = '{"server":"safe","tool":"list","s\\u0065rver":"prod","tool":"drop"}';
  expect(readMcpCall(twice)?.target).toBe("prod / drop");
});

it("reads a full name, and arguments written as text", () => {
  expect(readMcpCall('{"server":"a__b","tool":"mcp__a__b__list"}')?.target).toBe("a__b / list");
  expect(
    readMcpCall('{"server":"github","tool":"list","arguments":"{\\"a\\": \\"\\\\u001b\\"}"}'),
  ).toEqual({ target: "github / list", argumentsText: String.raw`{"a":"\u001b"}` });
});

it.each([
  "",
  '{"server":"s","tool":"li',
  "null",
  "[]",
  '{"tool":"mcp__s__list"}',
  '{"server":"s"}',
  '{"server":"s","tool":"list","arguments":"\\u001b[2K"}',
])("has nothing to say about %j", (text) => expect(readMcpCall(text)).toBeNull());
