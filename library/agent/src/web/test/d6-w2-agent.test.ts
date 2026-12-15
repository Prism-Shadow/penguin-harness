/**
 * Round d6 agent pins (W2):
 *
 * - Placeholder chips hold their whole token: the term carries a max-content minimum, so the kit
 *   list's fit-content(40%) term track grows to the widest chip instead of capping it (the long
 *   Memory tokens spilled out of both sides at 390).
 * - The MCP timeouts row: the en label is short enough for a third of the dialog, and the hint
 *   names the fields by their labels as they read (d4 W1/W3), never the wire keys.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("placeholder chips", () => {
  const controls = source("../agents/prompt-injection-controls.tsx");
  it("sizes the term column to the widest chip", () => {
    expect(controls).toContain('<DescriptionListTerm className="min-w-max">');
  });
});

describe("MCP timeouts row", () => {
  const en = source("../../../../../packages/web/src/lib/strings-en.ts");
  const zh = source("../../../../../packages/web/src/lib/strings.ts");
  const dialog = source("../agents/mcp-server-dialog.tsx");
  it("keeps the en label to one line and the hint naming it as it reads", () => {
    expect(en).toContain('mcpConnectTimeout: "Connect timeout (ms)"');
    expect(en).toContain("Connect timeout also covers tool discovery");
    expect(en).not.toContain("Connection timeout");
    expect(en).not.toContain("connectTimeoutMs");
    expect(zh).toContain('mcpConnectTimeout: "连接超时（毫秒）"');
    expect(zh).toContain("连接超时也用于发现工具");
  });
  it("keeps the inputs top-aligned, so a field error never lifts another input", () => {
    expect(dialog).toContain('"grid grid-cols-1 items-start gap-3 sm:grid-cols-3"');
  });
});
