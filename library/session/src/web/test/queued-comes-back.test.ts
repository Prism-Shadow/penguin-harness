// @vitest-environment jsdom
/**
 * Messages no run delivered come back into the message box, and the server keeps each of them
 * until this browser has it.
 *
 * - Given several, they stand in the box in the order they were typed, over what is there. The
 *   server is asked to drop them only once the stored draft holds them.
 * - Given a page that goes away while it reads them, nothing is asked to be dropped.
 * - Given a server that did not hear that they were taken, the next page tells it, and puts nothing
 *   into the box a second time, also when the words were sent on meanwhile.
 * - Given another page has them, or a request that failed, the page asks again after a minute.
 * - Given a page opened again while the message it shows is on its way, one that comes back waits
 *   until that has gone.
 * - Given a server that knows only the request that hands over and drops, that one is used.
 */
import { createElement as h, useState, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  loadDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, run, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type PendingSteeringInfo = NonNullable<
  ComponentProps<typeof ChatInput>["returnedSteering"]
>[number];
type Props = ComponentProps<typeof ChatInput>;

const SESSION = "s-stopped";

let draft: ReturnType<typeof useSessionDraft>;
/** The server's answer to a message that is sent. */
let post: () => Promise<boolean>;
const listOf = (ids: readonly string[]): PendingSteeringInfo[] =>
  ids.map((id) => ({ id, text: id, images: 0, files: 0 }));
/** The composer of a conversation, with its stored draft, as the chat page puts them together. */
function Composer({ offered }: { offered: readonly string[] }) {
  const [list] = useState(() => listOf(offered));
  draft = useSessionDraft(SESSION);
  const sentFrom = draft;
  const props = {
    status: "idle",
    sessionId: SESSION,
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => {
      const went = await post();
      if (went) sentFrom.discard();
      return went;
    },
    draft: draft.key,
    onStop: async () => {},
    initialText: draft.initial.text,
    onTextChange: draft.onTextChange,
    returnedSteering: list,
    onRecallSteering: async () => null,
  } as unknown as Props;
  return h(ChatInput, props);
}
const open = (...offered: string[]) =>
  mount(
    h(
      MemoryRouter,
      { initialEntries: ["/"] },
      h(AuthProvider, null, h(SignedIn, null, h(LocaleProvider, null, h(Composer, { offered })))),
    ),
  );

const box = () => document.querySelector("textarea")!.value;
const send = () =>
  run(() =>
    document
      .querySelector("textarea")!
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
      ),
  );
const stored = () => loadDraft(sessionDraftKey(ADMIN_ME.user.userId, SESSION));
const message = (text: string) => ({ id: text, text, images: [], files: [] });

let net: FakeFetch;
/** What the server answers a page that reads the messages, and one that has a message dropped. */
let read: () => Response | Promise<Response>;
let drop: (id: string) => Response | Promise<Response>;
const asked = () =>
  net.requests
    .filter(({ path }) => /\/(steer\/|returned$)/.test(path))
    .map(({ method, path }) => `${method} ${decodeURIComponent(path.split("/").at(-1)!)}`);

const WORDS = ["first thing", "second thing", "third thing"];
const READ = "GET returned";

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  post = async () => true;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  read = () => json({ messages: WORDS.map(message) });
  drop = (id) => json(message(id));
  net = stubFetch(async ({ path }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path.endsWith("/returned")) return read();
    const id = path.split("/steer/")[1];
    return id === undefined ? apiError(404, "not_found") : drop(decodeURIComponent(id));
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  vi.unstubAllGlobals();
});

const store = (text: string) =>
  localStorage.setItem(sessionDraftKey(ADMIN_ME.user.userId, SESSION), JSON.stringify({ text }));

it("puts them back in order over what is in the box, and drops them once they are stored", async () => {
  store("typed since");
  const then: (string | undefined)[] = [];
  drop = (id) => {
    then.push(stored().text);
    return json(message(id));
  };
  await open(...WORDS);
  await waitFor(() => asked().length === 4);
  const all = [...WORDS, "typed since"].join("\n");
  expect(asked()).toEqual([READ, ...WORDS.map((id) => `DELETE ${id}`)]);
  expect(then).toEqual([all, all, all]);
  expect(box()).toBe(all);
});

it("leaves them to the next page when this one goes while it reads them", async () => {
  let arrive = (_: Response) => {};
  read = () => new Promise<Response>((resolve) => (arrive = resolve));
  await open(...WORDS);
  await waitFor(() => asked().length === 1);
  await unmountAll();
  arrive(json({ messages: WORDS.map(message) }));
  await settle();
  expect(asked()).toEqual([READ]);
  expect(stored().text ?? "").toBe("");
});

it.each([false, true])(
  "puts them in once when the server did not hear it (sent on meanwhile: %s)",
  async (sentOn) => {
    drop = () => Promise.reject(new TypeError("the line is dead"));
    await open(...WORDS);
    await waitFor(() => asked().length === 4);
    if (sentOn) await send();
    await unmountAll();

    drop = () => apiError(409, "not_pending");
    await open(...WORDS);
    await waitFor(() => asked().length === 7);
    await settle();
    expect(asked().slice(4)).toEqual(WORDS.map((id) => `DELETE ${id}`));
    expect(box()).toBe(sentOn ? "" : WORDS.join("\n"));
  },
);

it.each([
  ["another page has them", () => json({ messages: [], later: true })],
  ["the server had a fault", () => apiError(500, "internal")],
])("asks again after a minute when %s", async (_, answer) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const working = read;
  read = answer;
  await open(...WORDS);
  await waitFor(() => asked().length === 1);
  await settle();
  expect(box()).toBe("");
  read = working;
  await run(() => vi.advanceTimersByTimeAsync(62_000));
  await waitFor(() => box() === WORDS.join("\n"));
});

it("waits for the message that the box was opened with", async () => {
  const gone = Promise.withResolvers<boolean>();
  post = () => gone.promise;
  store("on its way");
  await open();
  await waitFor(() => box() === "on its way");
  await send();
  await unmountAll();
  await open(...WORDS);
  await waitFor(() => asked().length === 1);
  await settle();
  expect(box()).toBe("on its way");
  await run(() => gone.resolve(true));
  await waitFor(() => box() === WORDS.join("\n"));
});

it("takes them the old way from a server that only knows that one", async () => {
  read = () => apiError(404, "not_found");
  await open(...WORDS);
  await waitFor(() => box() === WORDS.join("\n"));
});
