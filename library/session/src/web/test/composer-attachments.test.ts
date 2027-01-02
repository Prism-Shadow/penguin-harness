// @vitest-environment jsdom
/**
 * What a conversation's composer has attached waits with its unsent text (chat-input.tsx over
 * draft-uploads.ts). The page is what the app builds: the composer inside an `<Activity>`, which
 * hides it while another conversation is on screen or its history is read again.
 *
 * - Given a page that is hidden while a file uploads, when it is shown again, then the file is
 *   there, its upload has gone on, and the message takes it along. The same for a composer given no
 *   tray to use: hiding it is not closing it.
 * - Given a message that waited for longer than the server keeps an upload, when its page is shown
 *   again, then the file is uploaded again, and the message names that copy.
 */
import { Activity, createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TaskInputPart } from "@prismshadow/penguin-server/api";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { AuthProvider, LocaleProvider, S, sessionUploads } from "@prismshadow/penguin-web/internal";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  pickFile,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  routeXhrToFetch,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Props = ComponentProps<typeof ChatInput>;

let server: FakeFetch;
/** Answers to the uploads so far, given when the test says so. */
let answers: (() => void)[] = [];
const onSend = vi.fn(async (_input: TaskInputPart[]) => true);

beforeEach(() => {
  answers = [];
  onSend.mockClear();
  stubLocalStorage();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  server = stubFetch(({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path !== "/api/me/uploads") return apiError(404, "not_found");
    const id = `up-${answers.length + 1}`;
    return new Promise((resolve) => answers.push(() => resolve(json({ uploadId: id }, 201))));
  });
  routeXhrToFetch();
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

/** A conversation's page: shown, or hidden behind another one. */
function page(mode: "visible" | "hidden", extra: Partial<Props>) {
  const props = {
    status: "idle",
    sessionId: "s-files",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend,
    onStop: async () => {},
    ...extra,
  } as Props;
  const composer = h(Activity, { mode, children: h(ChatInput, props) });
  const signedIn = h(SignedIn, null, h(LocaleProvider, null, composer));
  return h(MemoryRouter, null, h(AuthProvider, null, signedIn));
}

it.each([
  ["the message's tray", () => ({ draftUploads: sessionUploads("admin", "s-files") })],
  ["a tray of its own", () => ({})],
])("keeps a file over a page that was hidden, and renews an old upload, with %s", async (_, of) => {
  const extra = of();
  const view = await mount(page("visible", extra));
  await waitFor(() => document.querySelector("textarea") !== null);
  await pickFile(
    document.querySelector<HTMLInputElement>('input[type="file"]:not([accept])')!,
    new File(["notes"], "notes.txt", { type: "text/plain" }),
  );
  await waitFor(() => answers.length === 1);
  await view.rerender(page("hidden", extra));
  answers[0]!();
  await settle();
  await view.rerender(page("visible", extra));
  expect(server.requests.some(({ method }) => method === "DELETE")).toBe(false);

  await view.rerender(page("hidden", extra));
  const now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now + 25 * 60 * 60 * 1000);
  await view.rerender(page("visible", extra));
  await waitFor(() => answers.length === 2);
  answers[1]!();
  await settle();
  await click(button(S.chat.send));
  const file = { type: "file", fileName: "notes.txt", uploadId: "up-2" };
  expect(onSend.mock.lastCall![0]).toContainEqual(file);
});
