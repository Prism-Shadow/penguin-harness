// @vitest-environment jsdom
/**
 * What is staged in a Session's composer (chat-input.tsx, session-uploads.ts):
 * - Given a file staged in a conversation, when its page goes out of sight for another one and comes
 *   back, the file is still staged, and its upload was not thrown away.
 * - Given the same file, when the page is closed and the conversation opened again, it is still
 *   staged; the composer of a Session with the same id on another machine has nothing.
 * - Given the conversation is deleted, its staged file goes with it, and so does the server's copy.
 */
import { act, Activity, createElement as h, useState, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { AuthProvider, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  forgetSessionUploads,
  sessionUploads,
} from "@prismshadow/penguin-library-session/web/chat/session-uploads";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  routeXhrToFetch,
  stubFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const SESSION = ["admin", "demo", "s-1"] as const;

let unstaged: string[] = [];
let show: (shown: boolean) => void;

beforeEach(() => {
  stubLocalStorage();
  // jsdom has no `matchMedia`; the box asks it for the window's width: a wide one.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  unstaged = [];
  stubFetch(async ({ path, method }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path.startsWith("/api/me/uploads")) {
      if (method === "POST") return json({ uploadId: "up-1" }, 201);
      unstaged.push(path);
      return json({});
    }
    return apiError(404, "not_found");
  });
  routeXhrToFetch();
});
afterEach(async () => {
  await unmountAll();
  for (const machine of [null, "office"]) forgetSessionUploads(...SESSION, machine);
});

/** The composer of the Session in a page that can go out of sight, as page-slot.tsx hides one. */
function Page({ machine }: { machine: string | null }) {
  const [shown, setShown] = useState(true);
  show = setShown;
  const props = {
    draftUploads: sessionUploads(...SESSION, machine),
    machineId: machine,
    status: "idle",
    sessionId: SESSION[2],
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
  } as unknown as ComponentProps<typeof ChatInput>;
  return h(Activity, { mode: shown ? "visible" : "hidden", children: h(ChatInput, props) });
}

async function open(machine: string | null = null) {
  const page = h(SignedIn, null, h(LocaleProvider, null, h(Page, { machine })));
  await mount(h(MemoryRouter, null, h(AuthProvider, null, page)));
  await waitFor(() => document.querySelector("textarea") !== null);
}

async function stage(name: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]:not([accept])')!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File(["notes"], name, { type: "text/plain" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await settle();
}
const staged = (name: string) => (document.body.textContent ?? "").includes(name);

describe("files staged in a Session's composer", () => {
  it("are still staged after the page was out of sight", async () => {
    await open();
    await stage("notes.txt");
    expect(staged("notes.txt")).toBe(true);
    await act(async () => show(false));
    await act(async () => show(true));
    await settle();
    expect(staged("notes.txt")).toBe(true);
    expect(unstaged).toEqual([]);
  });

  it("come back with the conversation when its page is opened again, on its own machine only", async () => {
    await open();
    await stage("notes.txt");
    await unmountAll();
    await open("office");
    expect(staged("notes.txt")).toBe(false);
    await unmountAll();
    await open();
    expect(staged("notes.txt")).toBe(true);
  });

  it("go when the conversation is deleted", async () => {
    await open();
    await stage("notes.txt");
    await unmountAll();
    forgetSessionUploads(...SESSION, null);
    await settle();
    expect(unstaged).toHaveLength(1);
    await open();
    expect(staged("notes.txt")).toBe(false);
  });
});
