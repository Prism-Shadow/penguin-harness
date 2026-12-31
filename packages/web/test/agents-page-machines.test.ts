// @vitest-environment jsdom
/**
 * A machine's Agents on the Agents page (the agents feature's agents-page.tsx): that machine's own,
 * never folded into this server's (lib/agent-location.ts), and listed beside them in one list
 * (lib/machine-agent-lists.ts), the way the sidebar mixes machine Workspaces with local ones.
 *
 * - Given this server's `helper` and a connected machine that has a `default_agent` and a
 *   `helper` of its own, the page lists all three in one list, by creation, no section for the
 *   machine — the shared id is two cards — each of the machine's named `[SSH: gpu-box]` after
 *   its name, and none of this server's.
 * - A machine card's name and Settings open that Agent's settings page on that machine; the card
 *   does not make it the current Agent here. Its Skill, hook package and workbench counts open the
 *   Plugins tab on the sub-page that lists them, on that machine.
 * - Delete on a machine card names the machine before it deletes, deletes through that machine,
 *   and leaves this server's Agent of the same id where it was.
 * - Once a machine-only Agent is deleted, the session list stops asking that machine for its
 *   Sessions: they no longer show.
 * - Given a machine being brought back, the Agents it was last seen with stay in the list,
 *   greyed, the reason beside the tag and on every control, every control off; nothing is
 *   asked of that machine.
 * - The search box narrows the one list, machine Agents included.
 * - A machine's Agent says that its API is on and that newer defaults wait, also as a row under
 *   this server's of the same id.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { AgentSummary, SessionsBatchRequest } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { AgentsPage } from "@prismshadow/penguin-library-agent/web/agents/agents-page";
import { rememberMachineAgents } from "../src/lib/machine-cache";
import { PROJECT_ID, agentServer, mountAgentApp, topDialog, whereIs } from "./helpers/agent-app";
import type { FakeMachine } from "./helpers/agent-app";
import { button, click, type, unmountAll, waitFor } from "./helpers/dom";
import {
  cardMenu,
  cardMenuButton,
  closeMenu,
  pressCardMenu,
  pressDelete,
  reasonOf,
} from "./helpers/agent-card";

const GPU: FakeMachine = {
  machineId: "gpu1",
  alias: "gpu-box",
  agents: ["default_agent", "helper"],
};
const LAB: FakeMachine = { machineId: "lab1", alias: "lab", agents: [], reconnecting: true };

const tagOf = (alias: string) => en.chat.machineTag(alias);

/** The cards on the page, top to bottom. */
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-agent-card]")];

/** What a card is: its name, and the machine tag after it when it has one. */
function describeCard(card: HTMLElement): string {
  const name = card.querySelector("[data-agent-name]")?.getAttribute("data-agent-name") ?? "";
  const machine = card.querySelector("[data-agent-machine]")?.getAttribute("data-agent-machine");
  return machine === null || machine === undefined ? name : `${name} ${tagOf(machine)}`;
}

/** The card of `name`, on `alias` or (no alias) on this server. */
function cardOf(name: string, alias?: string): HTMLElement {
  const want = alias === undefined ? name : `${name} ${tagOf(alias)}`;
  const card = cards().find((c) => describeCard(c) === want);
  if (card === undefined) throw new Error(`no card for ${want}`);
  return card;
}

const sectionTitles = () =>
  [...document.querySelectorAll("section h2")].map((title) => title.textContent);

async function openPage(machines: FakeMachine[]) {
  const server = agentServer(undefined, { machines });
  const router = await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
  return { server, router };
}

describe("a machine's Agents on the Agents page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
  });

  it("lists them in one list with this server's, a shared id as a row under the first", async () => {
    await openPage([GPU]);
    await waitFor(() => cards().length === 3);
    expect(cards().map(describeCard)).toEqual([
      "Helper",
      `helper ${tagOf("gpu-box")}`,
      `default_agent ${tagOf("gpu-box")}`,
    ]);
    // No section of its own: the machine is named on its cards, nowhere else.
    expect(sectionTitles()).toEqual([]);
  });

  it("opens a machine Agent's settings on that machine, from its name and from Settings", async () => {
    const { router } = await openPage([GPU]);
    await waitFor(() => cards().length === 3);
    const card = cardOf("helper", "gpu-box");
    expect(card.querySelector("a")!.getAttribute("href")).toBe("/agents/helper?machine=gpu1");
    await pressCardMenu(card, en.common.settings);
    expect(whereIs(router)).toBe("/agents/helper?machine=gpu1");
  });

  it("says of each machine Agent that its API is on and that newer defaults wait", async () => {
    await openPage([{ ...GPU, marks: { apiEnabled: true, kernelOutdated: true } }]);
    await waitFor(() => cards().length === 3);
    for (const id of ["helper", "default_agent"]) {
      const card = cardOf(id, "gpu-box");
      expect(card.textContent).toContain(en.agent.apiOn);
      const link = [...card.querySelectorAll("a")].find(
        (a) => a.textContent === en.agent.kernelOutdatedHint,
      );
      expect(link?.getAttribute("href")).toBe(`/agents/${id}?machine=gpu1&tab=overview`);
    }
    expect(cardOf("Helper").textContent).not.toContain(en.agent.apiOn);
  });

  it("keeps a menu to what can be done: no counts, no entry that can never run", async () => {
    await openPage([GPU]);
    await waitFor(() => cards().length === 3);
    // Usage is this server's alone.
    expect(await cardMenu(cardOf("helper", "gpu-box"))).toEqual([
      en.common.settings,
      en.agent.exportAgent,
      en.agent.deleteAgent,
    ]);
    await closeMenu();
    // The built-in Agent can't be deleted anywhere.
    expect(await cardMenu(cardOf("default_agent", "gpu-box"))).toEqual([
      en.common.settings,
      en.agent.exportAgent,
    ]);
  });

  it("shows the ids of two Agents with one name, and of no other", async () => {
    agentServer(undefined, {
      machines: [GPU],
      moreAgents: [
        { agentId: "writer_a", name: "Writer" },
        { agentId: "writer_b", name: "Writer" },
      ],
    });
    await mountAgentApp(h(AgentsPage), { route: "/list", at: "/list" });
    await waitFor(() => cards().length === 5);
    const ids = () =>
      cards()
        .flatMap((card) => card.querySelector(".font-mono")?.textContent ?? [])
        .sort();
    expect(ids()).toEqual(["writer_a", "writer_b"]);
    // Also of the one that a search leaves alone on the list.
    await type(
      document.querySelector<HTMLInputElement>(`[aria-label="${en.agent.searchPlaceholder}"]`)!,
      "writer_a",
    );
    await waitFor(() => cards().length === 1);
    expect(ids()).toEqual(["writer_a"]);
  });

  it("deletes a machine's Agent through that machine, after naming it, and keeps this server's", async () => {
    const { server } = await openPage([GPU]);
    await waitFor(() => cards().length === 3);
    await pressDelete(cardOf("helper", "gpu-box"));
    expect(topDialog().textContent).toContain(en.agent.deleteConfirmOnMachine("helper", "gpu-box"));
    await click(button(en.common.delete));
    await waitFor(() => cards().length === 2);

    const deletes = server.fetch.requests.filter((r) => r.method === "DELETE");
    expect(deletes.map((r) => [r.machine, r.path])).toEqual([
      ["gpu1", `/api/projects/${PROJECT_ID}/agents/helper`],
    ]);
    expect(server.machineAgents("gpu1")).toEqual(["default_agent"]);
    expect(cards().map(describeCard)).toEqual(["Helper", `default_agent ${tagOf("gpu-box")}`]);
  });

  it("stops asking the machine for a deleted machine-only Agent's Sessions", async () => {
    const { server } = await openPage([{ ...GPU, agents: ["default_agent", "trainer"] }]);
    const batchPath = `/api/projects/${PROJECT_ID}/sessions/batch`;
    const lastBatchAsks = () =>
      (
        server.fetch.requests.filter((r) => r.machine === "gpu1" && r.path === batchPath).at(-1)
          ?.body as SessionsBatchRequest | undefined
      )?.requests.map((r) => r.agentId) ?? [];
    await waitFor(() => lastBatchAsks().includes("trainer"));
    await pressDelete(cardOf("trainer", "gpu-box"));
    await click(button(en.common.delete));
    await waitFor(() => !lastBatchAsks().includes("trainer"));
    expect(lastBatchAsks()).toContain("default_agent");
  });

  it("keeps a machine being brought back as last seen, greyed, inert, the reason on the card", async () => {
    rememberMachineAgents(PROJECT_ID, "lab1", [
      {
        agentId: "trainer",
        name: "Trainer",
        createdAt: "2026-10-01T00:00:00Z",
        sessionActivity: [],
        pluginUpdates: [],
      } as unknown as AgentSummary,
    ]);
    const { server } = await openPage([LAB]);
    await waitFor(() => cards().length === 2);
    expect(cards().map(describeCard)).toEqual(["Helper", `Trainer ${tagOf("lab")}`]);
    const card = cardOf("Trainer", "lab");
    const reason = en.machines.composer.reconnecting;
    // The reason sits beside the tag, named for assistive technology, and on every control.
    expect(card.querySelector(`[role="img"][aria-label="${reason}"]`)).not.toBeNull();
    expect(card.querySelector("a")).toBeNull();
    const newChat = [...card.querySelectorAll("button")].find(
      (b) => b.textContent === en.chat.newSessionMenu,
    )!;
    const menu = cardMenuButton(card);
    // Settings, Export and Delete live in the menu, which is off with the same reason.
    for (const control of [newChat, menu]) {
      expect(control.disabled).toBe(true);
      expect(reasonOf(control)).toBe(reason);
    }
    expect(server.fetch.requests.filter((r) => r.machine === "lab1")).toEqual([]);
  });

  it("narrows the one list with the search box, machine Agents included", async () => {
    await openPage([{ ...GPU, agents: ["default_agent", "trainer"] }]);
    await waitFor(() => cards().length === 3);
    const search = document.querySelector<HTMLInputElement>(
      `input[placeholder="${en.agent.searchPlaceholder}"]`,
    )!;
    await type(search, "train");
    expect(cards().map(describeCard)).toEqual([`trainer ${tagOf("gpu-box")}`]);
    await type(search, "helper");
    expect(cards().map(describeCard)).toEqual(["Helper"]);
  });
});
