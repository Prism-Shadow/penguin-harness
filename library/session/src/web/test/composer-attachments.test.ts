// @vitest-environment jsdom
/**
 * What a conversation's composer has attached waits with its unsent text (chat-input.tsx over
 * session-ui-state.ts). The page is what the app builds: the composer inside an `<Activity>`, which
 * hides it while its history is read again; another conversation takes it off the page.
 *
 * - Given attached files, when the page is hidden and shown again, then all of them are there and
 *   none was taken back from the server.
 * - Given an upload still running, when the page is hidden, then it carries on and the message can
 *   be sent once the page is back; one that failed is back as failed, with its retry.
 * - Given a page that was closed, when the conversation is opened again, then its files are there;
 *   another conversation, another account and a page with a text of its own show none of them.
 * - Given a message that was sent, or a file that was removed, then neither comes back.
 * - Given a deleted conversation, then its uploads are taken back from the server.
 * - Given an upload that is still running in one conversation, then another one's does not wait.
 * - Given a message that waited for longer than the server keeps an upload, when its page is shown
 *   again, then the file is uploaded again, and the message names that copy.
 * - Given files attached while a message goes to a run that has just ended, then its second try takes
 *   only its own file, and theirs stay in the box, uploaded or not.
 * - Given an upload that is still running, Enter sends nothing and says why; the words stay.
 * - Given a message whose file the server has lost, it can have the box upload it again.
 */
import { Activity, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskInputPart } from "@prismshadow/penguin-server/api";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  SessionUiStateProvider,
  resetAllSessionUiSnapshots,
} from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import {
  AuthProvider,
  LocaleProvider,
  S,
  forgetSessionUploads,
  sessionUploads,
} from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  hasButton,
  mount,
  pickFile,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  routeXhrToFetch,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";

let server: FakeFetch;
/** How the server's staging answers the next uploads. */
let stage: () => Response | Promise<Response>;
let staged = 0;
const sent: TaskInputPart[][] = [];
/** Conversations the test opened, so that nothing of one reaches the next. */
const opened = new Set<string>();

beforeEach(() => {
  staged = 0;
  sent.length = 0;
  stage = () => json({ uploadId: `up-${++staged}` }, 201);
  server = stubFetch((request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/me/prefs") return json({ prefs: {} });
    if (request.path === "/api/me/uploads") return stage();
    if (request.path.startsWith("/api/me/uploads/")) return new Response(null, { status: 204 });
    return apiError(404, "not_found");
  });
  routeXhrToFetch();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  opened.forEach(forgetSessionUploads);
  opened.clear();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A conversation's page: shown, or hidden behind another one. */
function page(
  sessionId: string,
  options: {
    hidden?: boolean;
    user?: string;
    own?: string;
    box?: Partial<ComponentProps<typeof ChatInput>>;
  } = {},
) {
  const { hidden = false, user = "admin", own, box = {} } = options;
  opened.add(sessionId);
  return h(
    MemoryRouter,
    null,
    h(
      LocaleProvider,
      null,
      h(
        AuthProvider,
        null,
        h(
          SignedIn,
          null,
          h(SessionUiStateProvider, {
            scopeKey: own ? null : user,
            sessionId,
            children: h(Activity, {
              mode: hidden ? "hidden" : "visible",
              children: h(ChatInput, {
                status: "idle",
                sessionId,
                // A page beside a tool has a text of its own, and files of its own.
                ...(own ? { draftUploads: sessionUploads(user, sessionId, own) } : {}),
                onSend: async (input: TaskInputPart[]) => {
                  sent.push(input);
                  return true;
                },
                onStop: async () => {},
                modelRef: { provider: "custom", modelId: "m-1" },
                contextNow: 0,
                vision: true,
                approvalMode: "allow-all",
                approvalModes: ["allow-all"],
                sandbox: { mode: "danger-full-access", network: "open" },
                onChangePermission: () => {},
                modeSaving: false,
                agents: [],
                skills: [],
                machineId: null,
                ...box,
              }),
            }),
          }),
        ),
      ),
    ),
  );
}

async function open(...args: Parameters<typeof page>) {
  const mounted = await mount(page(...args));
  await waitFor(() => document.querySelector("textarea") !== null);
  return mounted;
}

const attach = (name: string) =>
  pickFile(
    document.querySelector<HTMLInputElement>('input[type="file"]:not([accept])')!,
    new File(["notes"], name, { type: "text/plain" }),
  );
const enter = (box: HTMLElement) =>
  run(() =>
    box.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );
/** The attached files, by the button that removes each. */
const attached = () =>
  [...document.querySelectorAll("button")]
    .map((b) => b.getAttribute("aria-label") ?? "")
    .filter((label) => label.startsWith(`${S.chat.removeFile} `))
    .map((label) => label.slice(S.chat.removeFile.length + 1));
/** The uploads the page asked the server to drop. */
const dropped = () =>
  server.requests
    .filter((r) => r.method === "DELETE" && r.path.startsWith("/api/me/uploads/"))
    .map((r) => r.path.split("/").at(-1));
const files = (input: TaskInputPart[] | undefined) =>
  (input ?? []).filter((part) => part.type === "file");

describe("the attachments of an unsent message", () => {
  it("are all there when the page was hidden and is shown again, still on the server", async () => {
    const view = await open("a");
    await attach("one.txt");
    await attach("two.txt");
    await waitFor(() => staged === 2);
    await view.rerender(page("a", { hidden: true }));
    await view.rerender(page("a"));
    expect(attached()).toEqual(["one.txt", "two.txt"]);
    expect(dropped()).toEqual([]);
  });

  it("carry on uploading behind the page, and the message takes them along", async () => {
    let answer!: (response: Response) => void;
    stage = () => new Promise((resolve) => (answer = resolve));
    const view = await open("a");
    await attach("slow.txt");
    await view.rerender(page("a", { hidden: true }));
    answer(json({ uploadId: "up-slow" }, 201));
    await settle();
    await view.rerender(page("a"));
    await click(button(S.chat.send));
    expect(files(sent[0])).toEqual([{ type: "file", fileName: "slow.txt", uploadId: "up-slow" }]);
  });

  it("are back as failed, to be tried again, when the server refused them", async () => {
    const accepts = stage;
    stage = () => apiError(400, "upload_refused");
    const retry = S.chat.retryUpload;
    const view = await open("a");
    await attach("refused.txt");
    await waitFor(() => hasButton(retry));
    expect(document.body.textContent).toContain(S.chat.attachmentRefused("upload_refused"));
    await view.rerender(page("a", { hidden: true }));
    await view.rerender(page("a"));
    expect(attached()).toEqual(["refused.txt"]);
    stage = accepts;
    await click(button(retry));
    await waitFor(() => !hasButton(retry) && staged === 1);
    expect(attached()).toEqual(["refused.txt"]);
  });

  it("wait for the closed conversation to be opened again, and show nowhere else", async () => {
    const first = await open("a");
    await attach("mine.txt");
    await waitFor(() => staged === 1);
    await first.unmount();
    for (const other of [
      page("b"),
      page("a", { user: "someone-else" }),
      page("a", { own: "a page with its own text" }),
    ]) {
      const view = await mount(other);
      await waitFor(() => document.querySelector("textarea") !== null);
      expect(attached()).toEqual([]);
      await view.unmount();
    }
    await open("a");
    expect(attached()).toEqual(["mine.txt"]);
  });

  it("do not come back once removed or sent", async () => {
    const view = await open("a");
    await attach("removed.txt");
    await attach("sent.txt");
    await waitFor(() => staged === 2);
    await click(button(`${S.chat.removeFile} removed.txt`));
    await click(button(S.chat.send));
    expect(files(sent[0]).map((part) => part.fileName)).toEqual(["sent.txt"]);
    await view.rerender(page("a", { hidden: true }));
    await view.rerender(page("a"));
    expect(attached()).toEqual([]);
    await view.unmount();
    await open("a");
    expect(attached()).toEqual([]);
    // The sent one is the server's now; only the removed one is taken back.
    expect(dropped()).toEqual(["up-1"]);
  });

  it("do not wait for what another conversation is still uploading", async () => {
    const accepts = stage;
    let started = 0;
    stage = () => (++started === 1 ? new Promise(() => {}) : accepts());
    const first = await open("a");
    await attach("large.txt");
    await waitFor(() => started === 1);
    await first.unmount();
    await open("b");
    await attach("small.txt");
    await waitFor(() => staged === 1);
    await click(button(S.chat.send));
    expect(files(sent[0])).toEqual([{ type: "file", fileName: "small.txt", uploadId: "up-1" }]);
  });

  it("are uploaded again when they waited longer than the server keeps them", async () => {
    const view = await open("a");
    await attach("old.txt");
    await waitFor(() => staged === 1);
    await view.rerender(page("a", { hidden: true }));
    const now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now + 25 * 60 * 60 * 1000);
    await view.rerender(page("a"));
    await waitFor(() => staged === 2);
    await click(button(S.chat.send));
    expect(files(sent[0])).toEqual([{ type: "file", fileName: "old.txt", uploadId: "up-2" }]);
    expect(dropped()).toEqual(["up-1"]);
  });

  it("hold the message while one is still uploading", async () => {
    const toasts = hearToasts();
    stage = () => new Promise(() => {});
    await open("a");
    await attach("slow.txt");
    const words = document.querySelector("textarea")!;
    await type(words, "Read it");
    await enter(words);
    expect(sent).toEqual([]);
    expect(words.value).toBe("Read it");
    expect(attached()).toEqual(["slow.txt"]);
    expect(toasts).toEqual([["info", S.chat.attachmentsPending]]);
  });

  it("are uploaded again for the message on its way when the server has lost them", async () => {
    let renewed: unknown;
    await open("a", {
      box: {
        onSend: async (_input, _goal, { uploadAgain }) => {
          renewed = await uploadAgain!(["up-1"]);
          return true;
        },
      },
    });
    await attach("lost.txt");
    await waitFor(() => staged === 1);
    await click(button(S.chat.send));
    await waitFor(() => renewed !== undefined);
    expect(renewed).toEqual(new Map([["up-1", "up-2"]]));
  });

  it("stay behind when the message before them goes a second time, its run just over", async () => {
    let answer!: (answer: "not_running") => void;
    await open("a", {
      box: {
        status: "running",
        onSteer: () => new Promise((resolve) => (answer = resolve)),
        onQueueFollowUp: async (input) => {
          sent.push(input);
          return true;
        },
      },
    });
    await attach("mine.txt");
    await waitFor(() => staged === 1);
    const words = document.querySelector("textarea")!;
    await type(words, "Read it");
    await enter(words);
    await attach("uploaded.txt");
    await waitFor(() => staged === 2);
    stage = () => new Promise(() => {});
    await attach("uploading.txt");
    await run(() => answer("not_running"));
    await waitFor(() => sent.length === 1);
    expect(files(sent[0])).toEqual([{ type: "file", fileName: "mine.txt", uploadId: "up-1" }]);
    await waitForMotion(() => !attached().includes("mine.txt"));
    expect(attached()).toEqual(["uploaded.txt", "uploading.txt"]);
    expect(dropped()).toEqual([]);
  });

  it("go with a deleted conversation, off the server too", async () => {
    const view = await open("a");
    await attach("gone.txt");
    await waitFor(() => staged === 1);
    await view.unmount();
    forgetSessionUploads("a");
    expect(dropped()).toEqual(["up-1"]);
    await open("a");
    expect(attached()).toEqual([]);
  });
});
