// @vitest-environment jsdom
/**
 * What a composer offers of its Agent: the Skills (features/chat/use-agent-skills.ts) and the
 * modes (features/chat/prompt-modes.ts), through the real read stores against a fake server whose
 * Agents and library a test changes.
 *
 * - Given nine conversations of one Agent opened one after the other, the server is asked once
 *   what the Agent has installed and once for its library.
 * - Given a conversation whose messages are on their way, nothing is asked; what is known of its
 *   Agent already is offered at once.
 * - Given two composers of an Agent on screen, a plugin installed, updated or uninstalled and a
 *   Skill removed in another window show in both as soon as the server says so. Two changes in a
 *   row show both, also when the second comes before the first was read.
 * - Given two Agents, a change to one is read for that one alone.
 * - Given an Agent on a machine, a change over there is read from the machine; this server's Agent
 *   of the same id is not asked again, and a change to it leaves the machine's alone.
 * - Given a Skill's file edited by hand, the next conversation opened shows it, the earlier list
 *   standing until then.
 * - Given a mode's plugin switched off or removed on the server, its mode is offered no longer.
 * - Given lists remembered from before a reload, the modes known then are offered until the
 *   server answers, and its answer replaces them; no Skill is offered before that.
 * - Given events were missed, what the Agent has installed is read again.
 * - Given a mode turned on in a conversation, a message sent before the Agent answered names it,
 *   and so does one sent while the kept list is older than the mode; once the Agent is known to
 *   lack the mode, no message names it.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import { useAgentSkills } from "@prismshadow/penguin-library-session/web/chat/use-agent-skills";
import {
  promptHooksField,
  saveSessionPromptModes,
  usePromptModes,
  useSessionSwitches,
} from "@prismshadow/penguin-library-session/web/chat/prompt-modes";
import {
  LocaleProvider,
  publishUserEvent,
  resetReadStores,
} from "@prismshadow/penguin-web/internal";
import { mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import type { Mounted } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const PROJECT = "proj";
const MACHINE = "QS7J4YVgSovi-Z2c";

/** What one Agent has: its Skills by name with their description, and its hook packages. */
interface Installed {
  skills: Record<string, string>;
  hooks: string[];
}

let fetch: FakeFetch;
/** By server ("here", or the machine's id) and Agent. */
let agents: Record<string, Installed>;
/** The library's composer modes, on every server. */
let library: string[];
/** Answers wait here while a test holds them. */
let held: Array<() => void> | null;

const mode = (name: string): PluginItem => ({
  name,
  description: "",
  version: "2026.12.01.1",
  package: `@penguinharness/${name}`,
  source: "builtin",
  skills: [],
  hooks: ["user_prompt"],
  mcpServers: [],
  composerMode: true,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  agents = { "here/a": { skills: { write: "Writes." }, hooks: ["plan"] } };
  library = ["plan", "review"];
  held = null;
  fetch = stubFetch(async (request) => {
    const [, agentId] = /\/agents\/([^/]+)\/plugins$/.exec(request.path) ?? [];
    const agent = agents[`${request.machine ?? "here"}/${agentId}`];
    // As the server does: the files are read when it is asked, the answer may take its time.
    const answer =
      request.path === "/api/plugins"
        ? { groups: [{ id: "other", title: "Other", plugins: library.map(mode) }] }
        : agent && {
            skills: Object.entries(agent.skills).map(([name, description]) => ({
              name,
              description,
              version: "",
            })),
            hooks: agent.hooks.map((name) => ({ name, description: "", version: "", events: [] })),
            mcpServers: [],
          };
    const body = answer === undefined ? null : structuredClone(answer);
    if (held !== null) await new Promise<void>((resolve) => held!.push(resolve));
    return body === null ? apiError(404, "not_found") : json(body);
  });
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  vi.useRealTimers();
});

interface Conversation {
  agentId?: string;
  machineId?: string | null;
  /** Its messages are there. */
  shown?: boolean;
}

/** A conversation's composer, as text: its Skills, its modes, the modes it could install. */
function Composer({ agentId = "a", machineId = null, shown = true }: Conversation) {
  const { skills } = useAgentSkills(PROJECT, agentId, machineId, shown);
  const { modes, offers } = usePromptModes(PROJECT, agentId, machineId, shown);
  return h(
    "p",
    null,
    [
      skills.map((s) => `${s.name}: ${s.description}`).join(" "),
      modes.map((m) => m.name).join(","),
      offers.map((m) => m.name).join(","),
    ].join(" | "),
  );
}
const composer = (of: Conversation = {}) => h(LocaleProvider, null, h(Composer, of));

const open = async (of: Conversation = {}): Promise<Mounted> => {
  const mounted = await mount(composer(of));
  await settle();
  return mounted;
};
const shows = (page: Mounted): string => page.container.textContent!;
/** The questions asked so far: which server, and about which Agent or its library. */
const asked = (): string[] =>
  fetch.requests.map(
    (r) => `${r.machine ?? "here"}/${/\/agents\/([^/]+)\/plugins$/.exec(r.path)?.[1] ?? "library"}`,
  );
const later = (ms: number): void => {
  vi.setSystemTime(Date.now() + ms);
};
const changed = (agentId: string): ServerEvent => ({
  type: "agent_installs_changed",
  projectId: PROJECT,
  agentId,
});
const onMachine = (event: ServerEvent): ServerEvent => ({
  type: "machine_event",
  machineId: MACHINE,
  event,
});
const say = (event: ServerEvent) => run(() => publishUserEvent(event));

describe("what a composer offers of its Agent", () => {
  it("is asked for once by nine conversations opened one after the other", async () => {
    for (let i = 0; i < 9; i++) {
      const page = await open();
      expect(shows(page)).toBe("write: Writes. | plan | review");
      await page.unmount();
      later(120);
    }
    expect(asked().sort()).toEqual(["here/a", "here/library"]);
  });

  it("is not asked for before the messages are there, and what is known is offered at once", async () => {
    const first = await open({ shown: false });
    expect(asked()).toEqual([]);
    expect(shows(first)).toBe(" |  | ");
    await first.rerender(composer({ shown: true }));
    await settle();
    expect(asked().sort()).toEqual(["here/a", "here/library"]);
    await first.unmount();

    later(60_000);
    const second = await open({ shown: false });
    expect(shows(second)).toBe("write: Writes. | plan | review");
    expect(asked()).toHaveLength(2);
  });

  it("follows what another window installs, updates and uninstalls, in every composer", async () => {
    const pages = [await open(), await open()];
    const all = (text: string) => expect(pages.map(shows)).toEqual([text, text]);

    agents["here/a"]!.skills.read = "Reads.";
    agents["here/a"]!.hooks.push("review");
    await say(changed("a"));
    all("write: Writes. read: Reads. | plan,review | ");

    agents["here/a"]!.skills.read = "Reads twice.";
    await say(changed("a"));
    all("write: Writes. read: Reads twice. | plan,review | ");

    agents["here/a"] = { skills: { write: "Writes." }, hooks: ["review"] };
    await say(changed("a"));
    all("write: Writes. | review | plan");

    delete agents["here/a"]!.skills.write;
    await say(changed("a"));
    all(" | review | plan");
    // One question per change, whoever shows it.
    expect(asked().filter((q) => q === "here/a")).toHaveLength(5);
  });

  it("shows the second of two changes that came before the first was read", async () => {
    const page = await open();
    held = [];
    agents["here/a"]!.skills = { one: "1" };
    await say(changed("a"));
    agents["here/a"]!.skills = { two: "2" };
    await say(changed("a"));
    const waiting = held;
    held = null;
    await run(() => waiting.forEach((answer) => answer()));
    await settle();
    expect(shows(page)).toBe("two: 2 | plan | review");
  });

  it("is read again for the changed Agent alone", async () => {
    agents["here/b"] = { skills: { draw: "Draws." }, hooks: [] };
    const a = await open();
    const b = await open({ agentId: "b" });
    agents["here/b"]!.skills = { draw: "Draws better." };
    agents["here/a"]!.skills = { write: "Not announced." };
    await say(changed("b"));
    expect([shows(a), shows(b)]).toEqual([
      "write: Writes. | plan | review",
      "draw: Draws better. |  | plan,review",
    ]);
    expect(asked().filter((q) => q !== "here/library")).toEqual(["here/a", "here/b", "here/b"]);
  });

  it("is a machine's own for an Agent there, and follows changes made there", async () => {
    agents[`${MACHINE}/a`] = { skills: { far: "Over there." }, hooks: ["review"] };
    const here = await open();
    const there = await open({ machineId: MACHINE });
    expect(shows(there)).toBe("far: Over there. | review | plan");

    agents[`${MACHINE}/a`]!.skills = { far: "Changed there." };
    await say(onMachine(changed("a")));
    expect(shows(there)).toBe("far: Changed there. | review | plan");
    expect(shows(here)).toBe("write: Writes. | plan | review");
    expect(asked().filter((q) => q === "here/a")).toHaveLength(1);

    await say(changed("a"));
    expect(asked().filter((q) => q === `${MACHINE}/a`)).toHaveLength(2);
  });

  it("shows a file edited by hand in the next conversation opened", async () => {
    const before = await open();
    agents["here/a"]!.skills.write = "Edited by hand.";
    later(3000);
    held = [];
    const after = await open();
    expect(shows(after)).toBe("write: Writes. | plan | review");
    const waiting = held;
    held = null;
    await run(() => waiting.forEach((answer) => answer()));
    for (const page of [before, after]) {
      expect(shows(page)).toBe("write: Edited by hand. | plan | review");
    }
  });

  it.each(["contributions_changed", "plugin_modules_changed"] as const)(
    "no longer has the mode of a plugin gone from the server's library (%s)",
    async (type) => {
      const page = await open();
      library = ["review"];
      await say({ type });
      expect(shows(page)).toBe("write: Writes. |  | review");
    },
  );

  it("is the modes known before a reload, and no Skill, until the server answered", async () => {
    await (await open()).unmount();
    resetReadStores();
    agents["here/a"] = { skills: { read: "Reads." }, hooks: ["review"] };
    library = ["plan", "review", "tone"];
    held = [];
    const page = await open();
    expect(shows(page)).toBe(" | plan | review");
    const waiting = held;
    held = null;
    await run(() => waiting.forEach((answer) => answer()));
    await settle();
    expect(shows(page)).toBe("read: Reads. | review | plan,tone");
  });

  it("is read again after events were missed", async () => {
    const page = await open();
    agents["here/a"]!.skills = { read: "Reads." };
    await say({ type: "resync_required" });
    expect(shows(page)).toBe("read: Reads. | plan | review");
  });
});

/** A conversation's message box: the modes a message sent now names, and the ones it shows as on. */
function Sends({ agentId = "a", machineId = null, shown = true }: Conversation) {
  const { modes, on } = useSessionSwitches(
    "admin",
    "s1",
    usePromptModes(PROJECT, agentId, machineId, shown),
  );
  const named = promptHooksField(on).promptHooks ?? [];
  const chips = modes.filter((m) => on.includes(m.name)).map((m) => m.name);
  return h("p", null, `${named.join(",")} | ${chips.join(",")}`);
}
const sends = (of: Conversation = {}) => h(LocaleProvider, null, h(Sends, of));

describe("a mode turned on in a conversation", () => {
  beforeEach(() => saveSessionPromptModes("admin", "s1", ["plan"]));

  it("goes with a message sent before the Agent answered", async () => {
    held = [];
    const page = await mount(sends({ shown: false }));
    expect(shows(page)).toBe("plan | ");
    await page.rerender(sends());
    await settle();
    expect(shows(page)).toBe("plan | ");
    const waiting = held;
    held = null;
    await run(() => waiting.forEach((answer) => answer()));
    await settle();
    expect(shows(page)).toBe("plan | plan");
  });

  it("goes with a message while the kept list is older than the mode", async () => {
    agents["here/a"]!.hooks = [];
    await (await open()).unmount();
    agents["here/a"]!.hooks = ["plan"];
    await say(changed("a"));
    later(60_000);
    const page = await mount(sends({ shown: false }));
    expect(shows(page)).toBe("plan | ");
    await page.rerender(sends());
    await settle();
    expect(shows(page)).toBe("plan | plan");
  });

  it("goes with a message while a list that lacks the mode is asked for again", async () => {
    agents["here/a"]!.hooks = [];
    await (await open()).unmount();
    later(60_000);
    held = [];
    const page = await mount(sends());
    await settle();
    expect(shows(page)).toBe("plan | ");
    const waiting = held;
    held = null;
    await run(() => waiting.forEach((answer) => answer()));
    await settle();
    expect(shows(page)).toBe(" | ");
  });

  it("goes with none once the Agent is known to lack it", async () => {
    agents["here/a"]!.hooks = [];
    const page = await mount(sends());
    await settle();
    expect(shows(page)).toBe(" | ");
  });
});
