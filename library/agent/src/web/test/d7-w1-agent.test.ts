/** @vitest-environment jsdom */
/**
 * Round d7 W1 agent pins:
 *
 * - W1-01 The Agent in the row under the message box: as the row narrows its name leaves and the
 *   avatar stays, and the button keeps the Agent's name as its accessible name.
 * - W1-02 The Agents list takes the card plane with its border, level with the Alert above it. The
 *   lists of an Agent's page are the kit's InsetGroup, which draws its own card.
 * - W1-03 The plugin update action reads 'Update 3 Agents' / '更新 3 个 Agent', with no status
 *   prefix and no '(s)'.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { AgentSelect } from "@prismshadow/penguin-library-agent/web/agents/agent-select";
import { S } from "@prismshadow/penguin-web/internal";
import { button, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const docs: AgentSummary = {
  agentId: "docs-expert",
  name: "Docs Expert",
  description: "",
  activeSessionCount: 0,
  sessionCount: 0,
  sessionActivity: [],
  toolCount: 0,
  version: 1,
  kernelOutdated: false,
  vaultKeyCount: 0,
  scheduleCount: 0,
  workbenchCount: 0,
  skillCount: 0,
  hookCount: 0,
  pluginUpdates: [],
  memoryCount: 0,
  apiEnabled: false,
};

afterEach(unmountAll);

describe("the Agent in the row under the message box", () => {
  it("leaves its name out on a narrow row and keeps it as the accessible name", async () => {
    await mount(h(AgentSelect, { agents: [docs], selected: docs, onSelect: vi.fn(), empty: "" }));
    const pill = button(S.chat.agentPillName("Docs Expert"));
    const name = [...pill.querySelectorAll("span")].find((s) => s.textContent === "Docs Expert")!;
    expect(name.dataset.leave).toBe("2");
    expect(pill.getAttribute("aria-label")).toBe(S.chat.agentPillName("Docs Expert"));
  });
});

describe("the framed Agents list", () => {
  it("takes the card fill with its border", () => {
    expect(source("../agents/agents-page.tsx")).toContain(
      'variant={framed ? "outline" : "default"}',
    );
  });
});

describe("the plugin update action", () => {
  const en = source("../../../../../packages/web/src/lib/strings-en.ts");
  const zh = source("../../../../../packages/web/src/lib/strings.ts");
  it("names the count of Agents without a status prefix", () => {
    expect(en).toContain(
      'updateOutdated: (n: number): string => (n === 1 ? "Update 1 Agent" : `Update ${n} Agents`)',
    );
    expect(zh).toContain("updateOutdated: (n: number): string => cjk`更新 ${n} 个 Agent`");
    expect(en).not.toContain("Agent install(s)");
  });
});
