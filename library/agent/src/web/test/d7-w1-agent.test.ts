/** @vitest-environment jsdom */
/**
 * Round d7 W1 agent pins:
 *
 * - W1-01 The Agent pill on the home tray: below 24rem of the tray it shows the avatar alone (the
 *   name hides by the `tray` container, which only the home tray sets), and the pill keeps the
 *   Agent's name as its accessible name, so the workspace is no longer the only part that gives way.
 * - W1-02 Framed lists that sit on the sheet take the card plane with their border, level with the
 *   Alert above them and the Settings cards beside them. The API keys list sits inside a Card and
 *   keeps no fill of its own.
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

describe("the Agent pill on a narrow tray", () => {
  it("hides its name by the tray container and keeps the name as the accessible name", async () => {
    await mount(h(AgentSelect, { agents: [docs], selected: docs, onSelect: vi.fn(), empty: "" }));
    const pill = button(S.chat.agentPillName("Docs Expert"));
    const name = [...pill.querySelectorAll("span")].find((s) => s.textContent === "Docs Expert")!;
    expect(name.className).toContain("@max-[24rem]/tray:hidden");
    expect(pill.getAttribute("aria-label")).toBe(S.chat.agentPillName("Docs Expert"));
  });
});

describe("framed lists on the sheet", () => {
  it("take the card fill with their border", () => {
    expect(source("../agents/agents-page.tsx")).toContain('framed && "rounded-xl border bg-card"');
    for (const file of ["schedules-tab", "vault-tab", "memory-tab", "mcp-servers-section"]) {
      expect(source(`../agents/${file}.tsx`)).toMatch(
        /<ItemGroup className="rounded-xl border bg-card"/,
      );
    }
  });
  it("leaves the API keys list, which sits inside a Card, without a fill", () => {
    expect(source("../agents/api-tab.tsx")).toContain('<ItemGroup className="rounded-xl border">');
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
