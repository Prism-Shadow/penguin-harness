// @vitest-environment jsdom
/**
 * The market card's button names one state, on one line (features/plugins/plugin-card.tsx,
 * plugin-action.ts). It used to key its word off the current Agent and add the Project-wide count
 * on a second line, so a plugin some other Agent had read "Install" over "Installed on 1 Agent".
 *
 * - Given a plugin installed on the machine's Agent and not on the current Agent, once both have
 *   answered the action reads Quick start (on the Agent that has it) alone; until the machine
 *   answers it may read Install, but no frame shows the two together.
 * - Given a plugin installed nowhere, the action reads Install; pressing it opens the install
 *   popover with the current Agent ticked, whose one press adds it there with no further
 *   question — the action reads the step, then Quick start. No frame of the card shows two
 *   states.
 * - Either way the action is one line of words, in the cards and in the list.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { PluginItem } from "@prismshadow/penguin-server/api";
import * as api from "../src/api/endpoints";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { PluginsPage } from "../src/features/plugins/plugins-page";
import {
  AGENT_ID,
  PROJECT_ID,
  agentServer,
  buttonIn,
  mountAgentApp,
  topDialog,
} from "./helpers/agent-app";
import type { FakeMachine } from "./helpers/agent-app";
import { click, unmountAll, waitFor, watchText } from "./helpers/dom";

const CHARTS = {
  name: "charts",
  description: "Draw charts",
  version: "1.0.0",
  title: "Charts",
  category: "office-productivity",
  skills: [{ name: "chart", description: "Draw a chart", version: "2026.10.01.1" }],
  hooks: [],
  mcpServers: [],
} as unknown as PluginItem;

const GPU: FakeMachine = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: [AGENT_ID],
  library: [CHARTS],
};

const ACTION = '[data-plugin="charts"] [data-install-button]';
/** The words on show: the label the button stacks over its other, invisible ones. */
const LABEL = `${ACTION} > span.grid > span:first-child`;
const INSTALL = en.skills.install;
const QUICK = en.plugins.quickAction;
const ADDING = en.plugins.installModel.stepShort.adding;
const action = () => document.querySelector<HTMLButtonElement>(ACTION);
const label = () => document.querySelector<HTMLElement>(LABEL)?.textContent;

/** Every word the action showed was one state's whole label (or nothing, before the card). */
const singleStates = (texts: string[]) =>
  texts.every((words) => ["", INSTALL, ADDING, QUICK].includes(words));

/** The action's words are one line: a text node alone, no element under its label. */
const oneLine = () => {
  const node = document.querySelector<HTMLElement>(LABEL)!;
  return node.children.length === 0 && !node.textContent!.includes("\n");
};

async function openMarket(layout: "cards" | "list") {
  localStorage.setItem("penguin.pluginsLayout", layout);
  return mountAgentApp(h(PluginsPage), { route: "/plugins", at: "/plugins" });
}

describe("the market card's install action", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  for (const layout of ["cards", "list"] as const) {
    it(`reads quick start alone for a plugin another Agent has (${layout})`, async () => {
      agentServer(undefined, { machines: [GPU], library: [CHARTS] });
      await api.installAgentPlugins(PROJECT_ID, AGENT_ID, ["charts"], "gpu1");
      const seen = watchText(LABEL);
      await openMarket(layout);
      await waitFor(() => label() === QUICK, 40);
      expect(oneLine()).toBe(true);
      expect(singleStates(seen.texts())).toBe(true);
    });
  }

  it("reads Install for a plugin no Agent has, adds it to the current Agent from one press in its popover, then reads quick start", async () => {
    agentServer(undefined, { library: [CHARTS] });
    await openMarket("cards");
    await waitFor(() => label() === INSTALL && !action()!.disabled, 40);
    expect(oneLine()).toBe(true);
    const seen = watchText(LABEL);

    await click(action()!);
    const ticked = topDialog().querySelector<HTMLInputElement>(`input[value="${AGENT_ID}"]`)!;
    expect(ticked.checked).toBe(true);
    await click(buttonIn(topDialog(), INSTALL));
    await waitFor(() => label() === QUICK, 40);
    expect(oneLine()).toBe(true);
    expect(seen.texts().at(-1)).toBe(QUICK);
    expect(singleStates(seen.texts())).toBe(true);
  });
});
