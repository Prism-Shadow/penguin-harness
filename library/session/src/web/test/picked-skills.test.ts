// @vitest-environment jsdom
/**
 * The Skills picked in a message box (chat-input.tsx) against the list of what the Agent has
 * (use-agent-skills.ts), which conversations share and a box may open with an old copy of. The real
 * message box and the real read store, against a fake server whose Agents a test changes.
 *
 * - Given a Skill installed and picked in another window while this one kept the Agent's old list,
 *   the conversation opens here with the pick, keeps it in the draft and sends the message with it.
 * - Given a Skill made by hand, which no server announces, the same, also right after the list was
 *   answered, and when the old list was still on its way as the box opened.
 * - Given a picked Skill the Agent no longer has, the box asks once and drops it, from the draft too.
 * - Given an Agent that cannot be asked, no pick is dropped.
 * - Given a draft that moves to another Agent, only the picks the new one has stay, and none while
 *   that is not known.
 */
import { createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { useAgentSkills } from "@prismshadow/penguin-library-session/web/chat/use-agent-skills";
import {
  AuthProvider,
  LocaleProvider,
  publishUserEvent,
  resetReadStores,
} from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import type { Mounted } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const PROJECT = "proj";

let fetch: FakeFetch;
/** The Skills each Agent has; an Agent that is not here cannot be asked. */
let agents: Record<string, string[]>;
/** Answers wait here while a test holds them. */
let held: Array<() => void> | null;
/** The Skills as the conversation's draft was last told; null while it was told nothing. */
let draft: string[] | null;
const saveDraft = (names: string[]): void => {
  draft = names;
};
const onSend = vi.fn(async (_input: unknown) => true);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  agents = { a: ["write"] };
  held = null;
  draft = null;
  onSend.mockClear();
  fetch = stubFetch(async ({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    const skills = agents[/\/agents\/([^/]+)\/plugins$/.exec(path)?.[1] ?? ""];
    // As the server does: the files are read when it is asked, the answer may take its time.
    const answer = skills && {
      skills: skills.map((name) => ({ name, description: `About ${name}.`, version: "" })),
      hooks: [],
      mcpServers: [],
    };
    if (held !== null && answer) await new Promise<void>((resolve) => held!.push(resolve));
    return answer ? json(answer) : apiError(404, "not_found");
  });
});
afterEach(async () => {
  await unmountAll();
  resetReadStores();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

interface Conversation {
  agentId?: string;
  /** The Skills its draft holds. */
  picked?: string[];
  /** Its messages are there. */
  shown?: boolean;
}

function Box({ agentId = "a", picked = [], shown = true }: Conversation) {
  const { skills, answer } = useAgentSkills(PROJECT, agentId, null, shown);
  return h(ChatInput, {
    status: "idle",
    sessionId: "s",
    agents: [],
    skills,
    skillsAnswer: answer,
    initialSkills: picked,
    initialText: "Look at the tide table",
    onSkillsChange: saveDraft,
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend,
    onStop: async () => {},
    onHandoff: async () => true,
    onSwitchModel: async () => true,
  } as unknown as ComponentProps<typeof ChatInput>);
}
const box = (of: Conversation) =>
  h(
    MemoryRouter,
    { initialEntries: ["/"] },
    h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, h(Box, of)))),
  );
const open = async (of: Conversation = {}): Promise<Mounted> => {
  const mounted = await mount(box(of));
  await settle();
  return mounted;
};
/** Another conversation of Agent `a` was open here, so this window holds the Agent's list of now. */
const openedBefore = async (): Promise<void> => {
  await (await open()).unmount();
};
/** Whether the box shows `name` among what goes with the message. */
const picked = (page: Mounted, name: string): boolean => page.container.textContent!.includes(name);
const asked = (): number => fetch.requests.filter((r) => r.path.endsWith("/plugins")).length;
const later = (ms: number): void => {
  vi.setSystemTime(Date.now() + ms);
};
const announce = () =>
  run(() => publishUserEvent({ type: "agent_installs_changed", projectId: PROJECT, agentId: "a" }));
const letGo = async (): Promise<void> => {
  const waiting = held!;
  held = null;
  await run(() => waiting.forEach((answer) => answer()));
  await settle();
};

describe("a picked Skill the kept list does not name", () => {
  it("stays when it was installed elsewhere, and the message goes with it", async () => {
    await openedBefore();
    agents.a = ["write", "tides"];
    await announce();
    later(60_000);

    // The messages are on their way: nothing is asked yet.
    const page = await open({ picked: ["tides"], shown: false });
    expect(picked(page, "tides")).toBe(true);
    expect(asked()).toBe(1);

    await page.rerender(box({ picked: ["tides"], shown: true }));
    await settle();
    expect(asked()).toBe(2);
    expect(picked(page, "tides")).toBe(true);
    expect(draft).toBeNull();

    await run(() =>
      page.container
        .querySelector("textarea")!
        .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
    );
    expect(onSend).toHaveBeenCalledOnce();
    expect(JSON.stringify(onSend.mock.calls[0]![0])).toContain("tides");
  });

  it.each([60_000, 100])("stays when it was made by hand, %d ms after the list", async (ms) => {
    await openedBefore();
    agents.a = ["write", "tides"];
    later(ms);
    const page = await open({ picked: ["tides"] });
    expect(asked()).toBe(2);
    expect(picked(page, "tides")).toBe(true);
    expect(draft).toBeNull();
  });

  it("stays when the old list is still on its way as the box opens", async () => {
    held = [];
    const before = await open();
    await before.unmount();
    agents.a = ["write", "tides"];
    later(1000);
    const page = await open({ picked: ["tides"], shown: false });
    later(1000);
    await letGo();
    expect(picked(page, "tides")).toBe(true);
    await page.rerender(box({ picked: ["tides"], shown: true }));
    await settle();
    expect(picked(page, "tides")).toBe(true);
    expect(draft).toBeNull();
  });

  it.each([60_000, 100])("goes when the Agent has it no more, %d ms after the list", async (ms) => {
    await openedBefore();
    later(ms);
    held = [];
    const page = await open({ picked: ["write", "tides"] });
    expect(picked(page, "tides")).toBe(true);
    later(1000);
    await letGo();
    expect(picked(page, "tides")).toBe(false);
    expect(picked(page, "write")).toBe(true);
    expect(draft).toEqual(["write"]);
    expect(asked()).toBe(2);
  });

  it("stays while the Agent cannot be asked", async () => {
    await openedBefore();
    later(60_000);
    delete agents.a;
    const page = await open({ picked: ["tides"] });
    expect(asked()).toBe(2);
    expect(picked(page, "tides")).toBe(true);
    expect(draft).toBeNull();
  });
});

describe("the Skills picked in a draft that moves to another Agent", () => {
  it("stay as far as the new Agent is known to have them", async () => {
    agents = { a: ["write", "tides"], b: ["write"] };
    await (await open({ agentId: "b" })).unmount();
    later(60_000);
    const page = await open({ picked: ["write", "tides"] });
    await page.rerender(box({ agentId: "b", picked: ["write", "tides"] }));
    expect(draft).toEqual(["write"]);
    expect(picked(page, "tides")).toBe(false);
  });

  it("go while it is not known what the new Agent has", async () => {
    agents = { a: ["write", "tides"], b: ["write"] };
    const page = await open({ picked: ["write", "tides"] });
    held = [];
    await page.rerender(box({ agentId: "b", picked: ["write", "tides"] }));
    expect(draft).toEqual([]);
    expect(picked(page, "tides")).toBe(false);
  });
});
