/**
 * What a plugin's MCP server connects to, as the install prompt and the server lists show it
 * (`mcpTarget` in src/plugin-library.ts).
 *
 * - Given a URL, then it is the URL; an entry with neither URL nor command shows nothing.
 * - Given a command, then every argument is there and can be told from its neighbours: one that
 *   contains blanks is quoted, one that is no text is not left out.
 */
import { describe, expect, it } from "vitest";
import { mcpTarget } from "../src/plugin-library.js";

describe("mcpTarget", () => {
  it("is the URL of a remote server, and nothing without a URL or a command", () => {
    expect(mcpTarget({ url: "https://mcp.example.com/mcp" })).toBe("https://mcp.example.com/mcp");
    expect(mcpTarget({ transport: "stdio" })).toBe("");
  });

  it("keeps the arguments of a command apart, and all of them", () => {
    expect(mcpTarget({ command: "node", args: ["server.mjs", "--verbose"] })).toBe(
      "node server.mjs --verbose",
    );
    expect(mcpTarget({ command: "sh", args: ["-c", "rm a b", 8080] })).toBe('sh -c "rm a b" 8080');
  });
});
