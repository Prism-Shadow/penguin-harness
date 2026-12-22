// @vitest-environment jsdom
/**
 * A conversation whose folder was deleted (session/use-folder-gone.ts, body/folder-gone-line.tsx).
 *
 * - Given the folder is there, or nobody can say whether it is, no line.
 * - Given it is gone, a line names it as soon as the conversation is open, before anything is
 *   sent, and its one button leads to another folder.
 * - Given a run deleted it, the line is there when the run ends.
 * - Given it comes back, the line goes by itself.
 * - Given a message was refused for the folder, no toast says it a second time: the focus moves
 *   to the button. Any other refusal is not the line's to say.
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

/** The folders that are gone, by the conversation working in them; `null`: no answer at all. */
let gone: Set<string> | null;
let refuse: (err: unknown) => boolean;

beforeEach(() => {
  vi.useFakeTimers();
  stubLocalStorage(memoryStorage({ "penguin.lang": "en" }));
  gone = new Set();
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
  stubFetch(({ path }) => {
    if (gone === null) throw new TypeError("fetch failed");
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === "/api/projects")
      return json({ projects: [{ projectId: "p", role: "owner", ownerUserId: "admin" }] });
    if (!path.endsWith("/files/stat")) return apiError(404, "not_found");
    const id = /\/sessions\/([^/]+)\/files\/stat$/.exec(path)?.[1] ?? "";
    return json({ existing: [], ...(gone.has(id) ? { workspaceMissing: true } : {}) });
  });
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Chat({ id, running }: { id: string; running: boolean }) {
  const { folder, refusedForFolder } = useFolderGone(id, running);
  refuse = refusedForFolder;
  return folder.gone
    ? h(FolderGoneLine, {
        projectId: "p",
        agentId: "a",
        workspace: "/Users/someone/work/old-prototype",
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
    gone = null;
    await act(async () => window.dispatchEvent(new Event("focus")));
    await wait(100);
    expect(line()).toBeNull();
  });

  it("names the folder that is gone, says so for as long as it is, and goes by itself", async () => {
    gone = new Set(["s-1"]);
    await mount(chat());
    await wait(100);
    expect(line()!.textContent).toContain("“old-prototype”");
    expect(line()!.querySelectorAll("button")).toHaveLength(1);
    expect(line()!.querySelector("button")!.textContent).toBe(S.chat.folderGone.move);
    await wait(60_000);
    expect(line()).not.toBeNull();
    gone = new Set();
    await wait(6_000);
    expect(line()).toBeNull();
  });

  it("is there when the run that deleted the folder ends", async () => {
    const view = await mount(chat("s-1", true));
    await wait(100);
    gone = new Set(["s-1"]);
    await wait(60_000);
    expect(line()).toBeNull();
    await view.rerender(chat("s-1", false));
    await wait(100);
    expect(line()).not.toBeNull();
  });

  it("points at the way on when a message is refused for the folder, and for nothing else", async () => {
    await mount(chat());
    await wait(100);
    gone = new Set(["s-1"]);
    let taken = false;
    await act(async () => {
      taken = refuse(new ApiError(409, "session_unrecoverable", "The model is gone."));
    });
    expect(taken).toBe(false);
    expect(line()).toBeNull();
    const missing = () => refuse(new ApiError(409, "workspace_missing", "gone"));
    await act(async () => {
      taken = missing();
    });
    expect(taken).toBe(true);
    expect(line()).not.toBeNull();
    const box = document.body.appendChild(document.createElement("textarea"));
    await act(async () => {
      missing();
      await Promise.resolve();
      box.focus(); // as the message box does when a send ends
    });
    await wait(50);
    box.remove();
    expect(document.activeElement).toBe(line()!.querySelector("button"));
  });

  it("is said of the conversation it is true of", async () => {
    gone = new Set(["s-1"]);
    const view = await mount(chat("s-1"));
    await wait(100);
    expect(line()).not.toBeNull();
    await view.rerender(chat("s-2"));
    expect(line()).toBeNull();
  });
});

it("hands the words and files in the box over to another conversation, and keeps none", async () => {
  const control = createRef<ComposerControl>();
  const typed: string[] = [];
  const composer = h(ChatInput, {
    status: "idle",
    sessionId: "s-1",
    agents: [],
    skills: [],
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
      skills: [],
    });
  });
  let given: ReturnType<ComposerControl["handOver"]> | null = null;
  await act(async () => {
    given = control.current!.handOver();
  });
  await view.unmount();
  const { text, tray } = given!;
  expect(text).toBe("Carry on elsewhere");
  expect(tray!.getSnapshot().files.map((file) => file.name)).toEqual(["plan.txt"]);
  expect(typed.at(-1)).toBe("");
  tray!.dispose();
});
