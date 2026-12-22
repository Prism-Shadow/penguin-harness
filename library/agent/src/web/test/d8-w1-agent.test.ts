/**
 * Round d8 W1 agent pins:
 *
 * - W1-01 The shared `PartGroup` (Plugins › Installed / Available, Skills, Hooks, Workbenches, the
 *   system Agent's apps) takes the card plane with its border, like the d7 framed lists, which keep
 *   theirs; the API keys list inside a Card keeps no fill.
 * - W1-02 The Agents list sets `gap-0`, so a one-Agent group's machine rows sit flush like a larger
 *   group's (where the kit's separator rule already sets it), and the list stays on the card plane.
 * - W1-03 / W1-05 The en Runtime timeout label is short enough to stay on one line beside the
 *   Thinking level select at 768, and the rail reads 'Last chat' (DF); the zh labels are unchanged.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

describe("Agent settings framed lists", () => {
  it("PartGroup sits on the card plane with its border", () => {
    expect(source("../agents/part-row.tsx")).toContain(
      '<ItemGroup aria-label={label} className="rounded-xl border bg-card">',
    );
  });
  it("keeps the d7 lists on the card plane and the API keys list without a fill", () => {
    for (const file of ["schedules-tab", "vault-tab", "memory-tab", "mcp-servers-section"]) {
      expect(source(`../agents/${file}.tsx`)).toMatch(
        /<ItemGroup className="rounded-xl border bg-card"/,
      );
    }
    expect(source("../agents/api-tab.tsx")).toContain('<ItemGroup className="rounded-xl border">');
  });
});

describe("the Agents list", () => {
  it("is flush in every group and stays on the card plane", () => {
    expect(source("../agents/agents-page.tsx")).toContain(
      'cn(framed && "rounded-xl border bg-card", "gap-0 overflow-hidden")',
    );
  });
});

describe("labels", () => {
  const en = source("../../../../../packages/web/src/lib/strings-en.ts");
  const zh = source("../../../../../packages/web/src/lib/strings.ts");
  it("shortens the en timeout label and names the last chat", () => {
    expect(en).toContain('timeoutMs: "Response timeout (ms)",');
    expect(en).toContain('lastConversation: "Last chat",');
    expect(zh).toContain('timeoutMs: "模型响应超时（毫秒）",');
    expect(zh).toContain('lastConversation: "最近一次对话",');
  });
});
