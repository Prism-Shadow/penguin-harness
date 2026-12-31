// @vitest-environment jsdom
/**
 * A conversation whose folder can't be used (session/use-folder-gone.ts, body/folder-gone-line.tsx).
 *
 * - Given the folder is there, or nobody can say whether it is, no line.
 * - Given it is gone, a line names it as soon as the conversation is open, before anything is
 *   sent, and its one button leads to another folder.
 * - Given an organization's desk, whose folder is set in its chart, the line has no button.
 * - Given it may not be read, or its drive isn't connected, the line says that and not that it is
 *   gone, and turns to what is true when that changes.
 * - Given a run deleted it, the line is there when the run ends.
 * - Given it comes back, the line goes by itself.
 * - Given an answer that takes long, no second question is asked beside it; what happened
 *   meanwhile is asked about after it.
 * - Given a message was refused for the folder, no toast says it a second time: the focus moves
 *   to the button, also when the line came with that refusal. Any other refusal is not the line's to say.
 * - Given another conversation, what was known of the first is not said of it.
 * - Given the box hands over what is in it, its files outlive the box and it keeps none of it.
 */
import {
  act,
  createElement as h,
  createRef,
  type ComponentProps,
  type FunctionComponent,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { FolderGoneLine } from "@prismshadow/penguin-library-session/web/chat/body/folder-gone-line";
import {
  ChatInput,
  type ComposerControl,
} from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { useFolderGone } from "@prismshadow/penguin-library-session/web/chat/session/use-folder-gone";
import type { WorkspaceTrouble } from "@prismshadow/penguin-server/api";
import {
  ApiError,
  AuthProvider,
  LocaleProvider,
  MachinesProvider,
  ProjectProvider,
  S,
  SessionsProvider,
} from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

/** What is wrong with a conversation's folder, by the conversation; `null`: no answer at all. */
let wrong: Record<string, WorkspaceTrouble> | null;
let refuse: (err: unknown) => boolean;
/** The questions asked, and what holds their answers back. */
let looks: number;
let held: Promise<void> | null;

beforeEach(() => {
  vi.useFakeTimers();
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  wrong = {};
  looks = 0;
  held = null;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal(
    "EventSource",
    class {
      addEventListener() {}
      removeEventListener() {}
      close() {}
    },
  );
  stubFetch(async ({ path }) => {
    if (wrong === null) throw new TypeError("fetch failed");
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/projects")
      return json({ projects: [{ projectId: "p", role: "owner", ownerUserId: "admin" }] });
    if (!path.endsWith("/files/stat")) return apiError(404, "not_found");
    looks += 1;
    const slow = held;
    const known = wrong;
    if (slow !== null) await slow;
    const id = /\/sessions\/([^/]+)\/files\/stat$/.exec(path)?.[1] ?? "";
    return json({ existing: [], ...(known[id] ? { workspaceTrouble: known[id] } : {}) });
  });
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

let drawn = 0;
function Chat({ id, running }: { id: string; running: boolean }) {
  drawn++;
  const { folder, refusedForFolder } = useFolderGone(id, running);
  refuse = refusedForFolder;
  return folder.trouble !== null
    ? h(FolderGoneLine, {
        projectId: "p",
        session: {
          agentId: "a",
          workspace: "/Users/someone/work/old-prototype",
          ...(id === "desk" ? { orgId: "o" } : {}),
        },
        trouble: folder.trouble,
        machineId: null,
        refusals: folder.refusals,
        onMove: () => {},
      })
    : null;
}
/** The folder picker behind the button reads the Sessions, so the chat stands in the whole page. */
const PAGE: FunctionComponent<{ children: ReactNode }>[] = [
  ({ children }) => h(SessionsProvider, { userEvents: [], children }),
  MachinesProvider,
  ProjectProvider,
  SignedIn,
  AuthProvider,
  LocaleProvider,
];
const chat = (id = "s-1", running = false) =>
  PAGE.reduce<ReactElement>(
    (inside, Provider) => h(Provider, null, inside),
    h(Chat, { id, running }),
  );
const line = () => document.querySelector<HTMLElement>("[data-folder-gone]");
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));

describe("the line over the message box", () => {
  it("is not there while the folder is, nor while nobody can say", async () => {
    await mount(chat());
    await wait(100);
    expect(line()).toBeNull();
    // Nor does the answer draw the conversation again.
    drawn = 0;
    await act(async () => window.dispatchEvent(new Event("focus")));
    await wait(100);
    expect(drawn).toBe(0);
    wrong = null;
    await act(async () => window.dispatchEvent(new Event("focus")));
    await wait(100);
    expect(line()).toBeNull();
  });

  it("names the folder that is gone, says so for as long as it is, and goes by itself", async () => {
    wrong = { "s-1": "missing" };
    await mount(chat());
    await wait(100);
    expect(line()!.textContent).toContain("“old-prototype”");
    expect(line()!.querySelectorAll("button")).toHaveLength(1);
    expect(line()!.querySelector("button")!.textContent).toBe(S.chat.folderGone.move);
    await wait(60_000);
    expect(line()).not.toBeNull();
    wrong = {};
    await wait(6_000);
    expect(line()).toBeNull();
  });

  it("offers no other folder to an organization's desk", async () => {
    wrong = { desk: "missing" };
    await mount(chat("desk"));
    await wait(100);
    expect(line()!.textContent).toContain("“old-prototype”");
    expect(line()!.querySelector("button")).toBeNull();
  });

  it("says that it may not be read, or that its drive isn't connected, instead of gone", async () => {
    wrong = { "s-1": "locked" };
    await mount(chat());
    await wait(100);
    expect(line()!.textContent).toContain("no permission to read the folder");
    wrong = { "s-1": "unplugged" };
    await wait(6_000);
    expect(line()!.textContent).toContain("on a drive that isn’t connected");
    expect(line()!.textContent).not.toContain("exist");
  });

  it("is there when the run that deleted the folder ends", async () => {
    const view = await mount(chat("s-1", true));
    await wait(100);
    wrong = { "s-1": "missing" };
    await wait(60_000);
    expect(line()).toBeNull();
    await view.rerender(chat("s-1", false));
    await wait(100);
    expect(line()).not.toBeNull();
  });

  it("asks one question at a time, and once more for what happened meanwhile", async () => {
    wrong = { "s-1": "missing" };
    const view = await mount(chat("s-1", true));
    await wait(100);
    expect(looks).toBe(1);
    let answer = () => {};
    held = new Promise((resolve) => (answer = resolve));
    await wait(60_000);
    expect(looks).toBe(2);
    // The run ends and the window comes to the front while that answer, of before, is on its way.
    wrong = {};
    await view.rerender(chat("s-1", false));
    await act(async () => window.dispatchEvent(new Event("focus")));
    await wait(100);
    expect(looks).toBe(2);
    held = null;
    await act(async () => answer());
    await wait(100);
    expect(looks).toBe(3);
    expect(line()).toBeNull();
  });

  it("points at the way on when a message is refused for the folder, and for nothing else", async () => {
    await mount(chat());
    await wait(100);
    wrong = { "s-1": "missing" };
    let taken = false;
    await act(async () => {
      taken = refuse(new ApiError(409, "session_unrecoverable", "The model is gone."));
    });
    expect(taken).toBe(false);
    expect(line()).toBeNull();
    const missing = () =>
      refuse(
        new ApiError(409, "session_unrecoverable", "gone", undefined, {
          workspaceTrouble: "missing",
        }),
      );
    await act(async () => {
      taken = missing();
    });
    expect(taken).toBe(true);
    await wait(50);
    // The line came with the refusal, and points at the way on from the first one.
    const way = line()!.querySelector("button");
    expect(document.activeElement).toBe(way);
    const box = document.body.appendChild(document.createElement("textarea"));
    await act(async () => {
      missing();
      await Promise.resolve();
      box.focus(); // as the message box does when a send ends
    });
    await wait(50);
    box.remove();
    expect(document.activeElement).toBe(way);
  });

  it("is said of the conversation it is true of", async () => {
    wrong = { "s-1": "missing" };
    const view = await mount(chat("s-1"));
    await wait(100);
    expect(line()).not.toBeNull();
    await view.rerender(chat("s-2"));
    expect(line()).toBeNull();
  });
});

it("hands what is in the box over to another conversation, and keeps none", async () => {
  const control = createRef<ComposerControl>();
  const typed: string[] = [];
  const picked: string[][] = [];
  const QUOTE = { kind: "excerpt", excerpt: "said before", text: "> said before" } as const;
  const composer = h(ChatInput, {
    status: "idle",
    sessionId: "s-1",
    agents: [],
    skills: [{ name: "review", description: "Reviews" }],
    initialSkills: ["review"],
    onSkillsChange: (names: string[]) => picked.push(names),
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "p", modelId: "m" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
    onTextChange: (text: string) => typed.push(text),
    controlRef: control,
  } as unknown as ComponentProps<typeof ChatInput>);
  const view = await mount(
    h(
      MemoryRouter,
      null,
      h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, composer))),
    ),
  );
  await wait(100);
  await act(async () => {
    control.current!.restoreMessage({
      text: "Carry on elsewhere",
      images: [],
      files: [{ fileName: "plan.txt", dataUrl: "data:text/plain;base64,Ym9keQ==" }],
      skills: ["review"],
    });
    control.current!.addReference(QUOTE);
  });
  expect(document.body.textContent).toContain(QUOTE.excerpt);
  let given: ReturnType<ComposerControl["handOver"]> | null = null;
  await act(async () => {
    given = control.current!.handOver();
  });
  // The page may stay mounted behind the next one: nothing of it stands in the box any more.
  expect(document.querySelector("textarea")!.value).toBe("");
  expect(document.body.textContent).not.toContain("plan.txt");
  expect(document.body.textContent).not.toContain(QUOTE.excerpt);
  await view.unmount();
  const { text, references, skills, tray } = given!;
  expect(text).toBe("Carry on elsewhere");
  expect(tray!.getSnapshot().files.map((file) => file.name)).toEqual(["plan.txt"]);
  expect(references).toEqual([QUOTE]);
  expect(skills).toEqual(["review"]);
  // The stored draft of this conversation keeps none of it either.
  expect(typed.at(-1)).toBe("");
  expect(picked.at(-1)).toEqual([]);
  tray!.dispose();
});
