// @vitest-environment jsdom
/**
 * A plugin offered above the composer to an Agent without it (plugin-offer.tsx), through the
 * real notice, prefs client and plugin wrappers, and a fake server that outlives each page.
 *
 * - An Agent that predates the plugin and lacks it is offered it, with what changes and that a
 *   Skill is added; nothing is written until the user answers.
 * - Add installs the plugin on that Agent alone, on the machine that holds it, through the ordinary
 *   installation, says when it works, and the notice goes. A refused installation says why and
 *   leaves the offer.
 * - Not now closes it in every later page of the account, for that Agent only.
 * - It is not made to an Agent that has the plugin or is newer than it, where the Project does not
 *   list the module or it does not run, by a server that does not say what is newer, or when the
 *   Agent's plugins cannot be read.
 * - An Agent of any age that has the Skill the plugin replaces is offered the swap, and told when
 *   that Skill was edited. One request does it, and the toast says where the old one is. A server
 *   that cannot tell the Skill's content makes no offer.
 * - A plugin removed from the Agent in the Web App, whole or as its Skill, is not offered again.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UiPrefs } from "@prismshadow/penguin-server/api";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import {
  button,
  click,
  hasButton,
  mount,
  settle,
  unmountAll,
} from "@prismshadow/penguin-web/test-helpers/dom";

interface AgentOnServer {
  skills: string[];
  /** The Project got the plugin after the Agent was made; undefined: a server that does not say. */
  predates: boolean | undefined;
}

let fetch: FakeFetch;
let prefs: UiPrefs;
let agents: Record<string, AgentOnServer>;
let module: { state: string; listed: boolean };
let refuseInstall: boolean;
let unreadable: boolean;
/** The content of the Agent's copy of the replaced Skill; null: a server without the route. */
let digest: string | null;

beforeEach(() => {
  prefs = {};
  agents = { old: { skills: [], predates: true }, other: { skills: [], predates: true } };
  module = { state: "running", listed: true };
  refuseInstall = false;
  unreadable = false;
  digest = "released";
  fetch = stubFetch((req) => {
    if (req.path.endsWith("/api/me/prefs")) {
      if (req.method === "PUT") prefs = { ...prefs, ...(req.body as UiPrefs) };
      return json({ prefs });
    }
    const agent = agents[/\/agents\/([^/]+)\//.exec(req.path)?.[1] ?? ""];
    if (agent === undefined) return apiError(404, "not_found");
    if (req.path.endsWith("/digest"))
      return digest === null ? apiError(404, "not_found") : json({ digest });
    const { names, replaces } = (req.method === "POST" ? req.body : {}) as {
      names?: string[];
      replaces?: string;
    };
    const replaced = replaces !== undefined && agent.skills.includes(replaces);
    if (names !== undefined) {
      if (refuseInstall) return apiError(500, "internal", "write failed");
      agent.skills = [...agent.skills.filter((name) => name !== replaces), ...names];
    }
    if (req.method === "DELETE") {
      agent.skills = [];
      return req.path.includes("/skills/")
        ? new Response(null, { status: 204 })
        : json({ removed: { skills: ["charts"], hooks: [], mcpServers: [], workbenches: [] } });
    }
    if (unreadable) return apiError(500, "internal", "unreadable");
    return json(
      {
        skills: agent.skills.map((name) => ({ name, description: "" })),
        hooks: [],
        mcpServers: [],
        workbenches: [],
        modules: [{ plugin: "charts", package: "@acme/charts", builtin: true, ...module }],
        ...(replaced
          ? { replaced: { skill: replaces, savedAs: "snapshots/skill-drawings.zip" } }
          : {}),
        ...(agent.predates !== undefined ? { newerPlugins: agent.predates ? ["charts"] : [] } : {}),
      },
      req.method === "POST" ? 201 : 200,
    );
  });
});
afterEach(unmountAll);

const PROMISE = "Replies can show charts.";
const offered = () => document.body.textContent?.includes(PROMISE) ?? false;
const writes = () => fetch.requests.filter((r) => r.method !== "GET");

/** A fresh page (new modules, so an unread account) with the composer's offer for `agentId`. */
async function page(agentId = "old", { machineId = null as string | null, begun = true } = {}) {
  await unmountAll();
  vi.resetModules();
  const web = await import("@prismshadow/penguin-web/internal");
  const { toastStore } = await import("@prismshadow/penguin-ui");
  const { PluginOfferNotice } =
    await import("@prismshadow/penguin-library-session/web/chat/plugin-offer");
  web.setActiveStrings(web.en);
  web.setPluginOffers([
    {
      order: 10,
      plugin: "charts",
      skill: "charts",
      words: {
        title: () => "Charts",
        promise: () => PROMISE,
        replaces: { skill: "drawings", released: ["released"] },
      },
      from: "ChartsWebModule",
    },
  ]);
  await mount(
    h(
      web.LocaleProvider,
      null,
      h(PluginOfferNotice, {
        target: { projectId: "p", agentId, machineId },
        agentName: "Helper",
        begun,
      }),
    ),
  );
  await settle();
  return {
    web,
    toasts: () =>
      toastStore
        .getState()
        .items.map((t) => t.text)
        .join("\n"),
  };
}

describe("a plugin offered to an Agent without it", () => {
  it("is offered with what changes and what is added, and writes nothing until it is answered", async () => {
    await page();
    expect(offered()).toBe(true);
    expect(document.body.textContent).toContain("Adds the Charts skill to this Agent");
    expect(document.body.textContent).toContain("for new conversations");
    expect(writes()).toEqual([]);
  });

  it("is installed on that Agent alone by one click, and says when it works", async () => {
    const { toasts } = await page();
    await click(button("Add"));
    await settle();

    expect(agents.old!.skills).toEqual(["charts"]);
    expect(agents.other!.skills).toEqual([]);
    expect(offered()).toBe(false);
    expect(toasts()).toContain("in new conversations");
  });

  it("on a new chat page it works in the conversation about to start", async () => {
    const { toasts } = await page("old", { begun: false });
    expect(document.body.textContent).not.toContain("new conversations");
    await click(button("Add"));
    await settle();
    expect(toasts()).toContain("Added Charts to Helper");
    expect(toasts()).not.toContain("new conversations");
  });

  it("on a machine's Agent it is installed over there", async () => {
    await page("old", { machineId: "M0000000000000001" });
    await click(button("Add"));
    await settle();
    const post = fetch.requests.find((r) => r.method === "POST");
    expect(post?.machine).toBe("M0000000000000001");
    expect(agents.old!.skills).toEqual(["charts"]);
  });

  it("a refused installation says why and leaves the offer", async () => {
    refuseInstall = true;
    const { toasts } = await page();
    await click(button("Add"));
    await settle();
    expect(toasts()).toContain("The server hit an internal error");
    expect(offered()).toBe(true);
    expect(hasButton("Add")).toBe(true);
  });

  it("turned down, it stays away from that Agent in every later page, and another Agent keeps its own offer", async () => {
    await page();
    await click(button("Not now"));
    await settle();
    expect(offered()).toBe(false);
    expect(agents.old!.skills).toEqual([]);

    await page();
    expect(offered()).toBe(false);
    await page("other");
    expect(offered()).toBe(true);
  });

  it.each<[string, () => void]>([
    ["has the plugin", () => (agents.old!.skills = ["charts"])],
    ["is newer than the plugin", () => (agents.old!.predates = false)],
    ["is on a server that does not say what is newer", () => (agents.old!.predates = undefined)],
    ["belongs to a Project without the plugin's module", () => (module.listed = false)],
    ["is where the module does not run", () => (module.state = "failed")],
    ["cannot be read", () => (unreadable = true)],
  ])("is not offered when the Agent %s", async (_case, given) => {
    given();
    await page();
    expect(offered()).toBe(false);
    expect(writes()).toEqual([]);
  });

  it("is not offered while the plugin's server module is off", async () => {
    const { web } = await page();
    expect(offered()).toBe(true);
    const { act } = await import("react");
    await act(async () => {
      web.setServerModuleGates(new Map([["ChartsWebModule", ["ChartsModule"]]]));
      web.setRunningServerModules([]);
    });
    expect(offered()).toBe(false);
  });

  describe("in the place of a Skill it replaces", () => {
    beforeEach(() => (agents.old = { skills: ["drawings"], predates: false }));

    it("is offered as a swap, which one request makes, and the toast says where the old one is", async () => {
      const { toasts } = await page();
      expect(document.body.textContent).toContain(
        "Replaces this Agent's drawings skill with Charts",
      );
      expect(document.body.textContent).not.toContain("You have changed");
      await click(button("Replace"));
      await settle();
      expect(writes().filter((r) => r.path.endsWith("/plugins"))).toHaveLength(1);
      expect(agents.old!.skills).toEqual(["charts"]);
      expect(offered()).toBe(false);
      expect(toasts()).toContain("snapshots/skill-drawings.zip");
    });

    it("says so when the user has edited the old Skill", async () => {
      digest = "edited";
      await page();
      expect(document.body.textContent).toContain("You have changed drawings");
    });

    it("keeps the old Skill when the installation is refused", async () => {
      refuseInstall = true;
      await page();
      await click(button("Replace"));
      await settle();
      expect(agents.old!.skills).toEqual(["drawings"]);
      expect(hasButton("Replace")).toBe(true);
    });

    it("is not offered by a server that cannot tell the old Skill's content", async () => {
      digest = null;
      await page();
      expect(offered()).toBe(false);
    });
  });

  it("is not offered again after the plugin was removed from the Agent, whole or as its Skill", async () => {
    for (const which of [{ plugin: "charts" }, { skill: "charts" }]) {
      prefs = {};
      const { web } = await page();
      expect(offered()).toBe(true);
      web.closePluginOffer({ projectId: "p", agentId: "old", machineId: null }, which);
      await settle();
      await page();
      expect(offered()).toBe(false);
    }
  });
});
