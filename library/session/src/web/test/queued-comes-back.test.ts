// @vitest-environment jsdom
/**
 * Messages no run delivered come back into the message box, and the server keeps each of them
 * until this browser has it.
 *
 * - Given several of them, they stand in the box in the order they were typed, over what is there.
 * - Given some of them that cannot be read at first, the others are in the box at once, and the late
 *   ones find their place among them seconds later. Given one that another page is taking, the older
 *   ones are left to that page.
 * - Given one, the server is asked to let it go only once the stored draft holds it.
 * - Given a page that goes away while it reads one, nothing is asked to be let go, and the next
 *   page has it.
 * - Given a page that went away after it had it and before the server heard so, the next page shows
 *   it once and tells the server.
 * - Given one whose words were sent on before the server heard that they were taken, the next page
 *   tells the server and leaves the box empty.
 * - Given a page opened again while the message it shows is on its way, one that comes back waits
 *   until that has gone, and the box holds it alone.
 * - Given one that is refused (another person's, or gone), the box stays as it is, without a word.
 * - Given one that could not be read, or whose removal the server did not hear, the page asks again
 *   when it is offered again, and does not put it into the box a second time.
 * - Given one that another page is taking, this one leaves it alone and asks again a minute later.
 * - Given a page that stores no draft, the server keeps the message until it was sent from the box,
 *   and the page goes on taking it meanwhile. No other window of the browser asks for it, and once
 *   the page has closed the next one has it at once, under the same name.
 * - Given a file the box has already, it is not put there a second time.
 * - Given a message that was sent on, nothing of it is put back, also when it had no words.
 * - Given a server that knows only the one request that hands over and removes, that one is used.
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
import {
  ASK_AGAIN_MS,
  ASK_SOON_MS,
  useReturnedMessages,
} from "@prismshadow/penguin-library-session/web/chat/use-returned-messages";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  mount,
  run,
  settle,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch, FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type PendingSteeringInfo = NonNullable<
  ComponentProps<typeof ChatInput>["returnedSteering"]
>[number];
type Props = ComponentProps<typeof ChatInput>;

const SESSION = "s-stopped";

let draft: ReturnType<typeof useSessionDraft>;
/** What the page does once a message with all that is in the box has gone. */
const sent = () =>
  draft.discard({
    sentAt: "2026-12-23T10:00:00.000Z",
    text: box(),
    skills: [],
    attachments: [],
    left: () => ({ text: "", references: [], skills: [] }),
  });
/** What the page knows of a message that is on its way out of the box. */
type OnItsWay = Pick<Props, "sendWaiting" | "alreadySent" | "onAlreadySent">;
let onItsWay: OnItsWay = {};
let goOn: (next: OnItsWay) => void;
/** Whether the page stores its draft; one beside a tool does not. */
let stores = true;
/** Locks as a browser has them, asked for with `ifAvailable`. */
function browserLocks() {
  const held = new Set<string>();
  const locks = {
    async request(name: string, _: LockOptions, work: LockGrantedCallback<unknown>) {
      if (held.has(name)) return work(null);
      held.add(name);
      try {
        return await work({ name, mode: "exclusive" });
      } finally {
        held.delete(name);
      }
    },
  };
  Object.defineProperty(navigator, "locks", { value: locks, configurable: true });
}
/** The next list of returned messages, as the server's next event brings it. */
let offer: (list: PendingSteeringInfo[]) => void;
const listOf = (ids: readonly string[]): PendingSteeringInfo[] =>
  ids.map((id) => ({ id, text: id, images: 0, files: 0 }));
/** The composer of a conversation, with its stored draft, as the chat page puts them together. */
function Composer({ offered }: { offered: readonly string[] }) {
  const [list, setList] = useState(() => listOf(offered));
  offer = setList;
  const [isStored] = useState(stores);
  const [sending, setSending] = useState(onItsWay);
  goOn = setSending;
  draft = useSessionDraft(isStored ? SESSION : null);
  const props = {
    status: "idle",
    sessionId: SESSION,
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
    ...sending,
    initialText: draft.initial.text,
    onTextChange: draft.onTextChange,
    returnedSteering: list,
    returned: useReturnedMessages(SESSION, draft),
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
const stored = () => loadDraft(sessionDraftKey(ADMIN_ME.user.userId, SESSION));
const message = (text: string) => ({ text, images: [], files: [] });

/** Whether no window is at the message. */
const free = () =>
  navigator.locks.request("take back the words", { ifAvailable: true }, async (lock) => !!lock);

let net: FakeFetch;
/** Answers a request about one of the messages; the rest is the app's own. */
let answer: (request: FetchRequest, id: string) => Response | Promise<Response>;
const asked = () =>
  net.requests
    .filter(({ path }) => path.includes("/steer/"))
    .map(({ method, path }) => `${method} ${decodeURIComponent(path.split("/").at(-1)!)}`);

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  stores = true;
  onItsWay = {};
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  answer = ({ method }, id) =>
    method === "GET" ? json(message(id)) : new Response(null, { status: 204 });
  net = stubFetch(async (request) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/me/prefs") return json({ prefs: {} });
    const id = request.path.split("/steer/")[1];
    return id === undefined ? apiError(404, "not_found") : answer(request, decodeURIComponent(id));
  });
});

afterEach(async () => {
  vi.useRealTimers();
  await unmountAll();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "locks");
});

it("puts them back in the order they were typed, over what is in the box", async () => {
  const words = ["first thing", "second thing", "third thing"];
  localStorage.setItem(
    sessionDraftKey(ADMIN_ME.user.userId, SESSION),
    JSON.stringify({ text: "typed since" }),
  );
  await open(...words);
  await waitFor(() => box().split("\n").length === 4);
  expect(box().split("\n")).toEqual([...words, "typed since"]);
});

it.each([
  ["its server was ending", () => Promise.reject(new TypeError("the line is dead"))],
  ["the server was closing", () => apiError(503, "server_draining")],
  ["the server had a fault", () => apiError(500, "internal")],
])("puts one that could not be read at first in its place: %s", async (_, refused) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const words = ["first thing", "second thing", "third thing", "fourth thing"];
  localStorage.setItem(
    sessionDraftKey(ADMIN_ME.user.userId, SESSION),
    JSON.stringify({ text: "typed since" }),
  );
  const working = answer;
  const late = ["second thing", "third thing"];
  answer = (request, id) => (late.includes(id) ? refused() : working(request, id));
  await open(...words);
  await waitFor(() => box().split("\n").length === 3);
  expect(box().split("\n")).toEqual(["first thing", "fourth thing", "typed since"]);
  expect(document.querySelectorAll("[data-slot=toast]").length).toBeLessThan(2);

  answer = working;
  await run(() => vi.advanceTimersByTimeAsync(ASK_SOON_MS));
  await waitFor(() => box().split("\n").length === 5);
  expect(box().split("\n")).toEqual([...words, "typed since"]);
});

it("leaves the older ones to the page that is taking the newest", async () => {
  const words = ["first thing", "second thing", "third thing"];
  const working = answer;
  answer = (request, id) =>
    id === "third thing" ? apiError(409, "being_taken") : working(request, id);
  await open(...words);
  await waitFor(() => asked().length > 0);
  await settle();
  expect(asked()).toEqual(["GET third thing"]);
  expect(box()).toBe("");

  answer = working;
  await run(() => offer(listOf(words)));
  await waitFor(() => box().split("\n").length === 3);
  expect(box().split("\n")).toEqual(words);
});

it("has the server let go of a message only once the stored draft holds it", async () => {
  let then: string | undefined;
  answer = ({ method }, id) => {
    if (method === "GET") return json(message(id));
    then = stored().text;
    return new Response(null, { status: 204 });
  };
  await open("the words");
  await waitFor(() => asked().length === 2);
  expect(asked()).toEqual(["GET the words", "DELETE the words"]);
  expect(then).toBe("the words");
  await waitFor(() => stored().tookBack === undefined);
  expect(box()).toBe("the words");
  expect(stored().text).toBe("the words");
});

it("leaves a message to the next page when this one goes while it reads it", async () => {
  let arrive = (_: Response) => {};
  answer = () => new Promise<Response>((resolve) => (arrive = resolve));
  await open("the words");
  await waitFor(() => asked().length === 1);
  await unmountAll();
  arrive(json(message("the words")));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked()).toEqual(["GET the words"]);
  expect(stored().text ?? "").toBe("");
});

it("shows a message once whose page went before the server heard that it was taken", async () => {
  const taken = answer;
  answer = (request, id) => {
    if (request.method === "GET") return taken(request, id);
    throw new TypeError("the line is dead");
  };
  await open("the words");
  await waitFor(() => asked().length === 2);
  await unmountAll();

  answer = taken;
  await open("the words");
  await waitFor(() => asked().length === 4);
  expect(asked().slice(2)).toEqual(["GET the words", "DELETE the words"]);
  await waitFor(() => stored().tookBack === undefined);
  expect(box()).toBe("the words");
  expect(stored().text).toBe("the words");
});

it("leaves words alone that were sent before the server heard that they were taken", async () => {
  const taken = answer;
  answer = (request, id) => {
    if (request.method === "GET") return taken(request, id);
    throw new TypeError("the line is dead");
  };
  await open("the words");
  await waitFor(() => asked().length === 2);
  await run(sent);
  await unmountAll();

  answer = taken;
  await open("the words");
  await waitFor(() => asked().length === 3);
  await waitFor(
    () => localStorage.getItem(sessionDraftKey(ADMIN_ME.user.userId, SESSION)) === null,
  );
  expect(box()).toBe("");
});

it("says nothing about a message that is not this person's", async () => {
  answer = () => apiError(409, "not_pending");
  await open("somebody else's");
  await waitFor(() => asked().length === 1);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked()).toEqual(["GET somebody else's"]);
  expect(box()).toBe("");
  expect(document.querySelector("[data-slot=toast]")).toBeNull();
});

it("takes it the old way from a server that only knows that one", async () => {
  let gone = false;
  answer = ({ method }, id) => {
    if (method === "GET") return apiError(404, "not_found");
    if (gone) return apiError(409, "not_pending");
    gone = true;
    return json(message(id));
  };
  await open("the words");
  await waitFor(() => box() === "the words");
  await waitFor(() => asked().length === 3 && stored().tookBack === undefined);
  expect(stored().text).toBe("the words");
});

it.each([
  ["the line was dead", () => Promise.reject(new TypeError("the line is dead"))],
  ["the server had a fault", () => apiError(500, "internal")],
])("asks again for a message it could not read, once it is offered again: %s", async (_, fault) => {
  const working = answer;
  answer = fault;
  await open("the words");
  await waitFor(() => asked().length === 1);
  await settle();
  expect(asked()).toEqual(["GET the words"]);
  expect(box()).toBe("");

  answer = working;
  await run(() => offer(listOf(["the words"])));
  await waitFor(() => asked().length === 3);
  expect(box()).toBe("the words");
});

it("tells a server that did not hear it, and leaves the box as it is by then", async () => {
  const working = answer;
  answer = (request, id) => {
    if (request.method === "GET") return working(request, id);
    throw new TypeError("the line is dead");
  };
  await open("the words");
  await waitFor(() => asked().length === 2);
  await type(document.querySelector("textarea")!, "something else");

  answer = working;
  await run(() => offer(listOf(["the words"])));
  await waitFor(() => asked().length === 3 && stored().tookBack === undefined);
  expect(asked().slice(2)).toEqual(["DELETE the words"]);
  expect(box()).toBe("something else");

  await run(() => offer(listOf(["the words"])));
  expect(asked()).toHaveLength(3);
});

it("leaves a message alone that another page is taking, and has it when that one went", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const working = answer;
  answer = () => apiError(409, "being_taken");
  await open("the words");
  await waitFor(() => asked().length === 1);
  await settle();
  expect(asked()).toEqual(["GET the words"]);
  expect(box()).toBe("");
  expect(document.querySelector("[data-slot=toast]")).toBeNull();

  answer = working;
  await run(() => vi.advanceTimersByTimeAsync(ASK_AGAIN_MS));
  await waitFor(() => asked().length === 3);
  expect(box()).toBe("the words");
});

it("asks under one name, which outlives a reload", async () => {
  const names: string[] = [];
  answer = ({ query }) => {
    names.push(query.get("page") ?? "");
    return apiError(409, "not_pending");
  };
  await open("one", "two");
  await waitFor(() => asked().length === 2);
  await unmountAll();
  await open("three");
  await waitFor(() => asked().length === 3);
  expect(names[0]).toMatch(/^[0-9a-f]{16}$/);
  expect(new Set(names).size).toBe(1);
  expect(sessionStorage.getItem("penguin.takesBackAs")).toBe(names[0]);
});

it("asks again in seconds, and then every minute, when the server says nothing in between", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  const working = answer;
  answer = () => Promise.reject(new TypeError("the line is dead"));
  await open("the words");
  await waitFor(() => asked().length === 1);
  await settle();
  await run(() => vi.advanceTimersByTimeAsync(ASK_SOON_MS));
  await waitFor(() => asked().length === 2);
  await settle();
  answer = working;
  await run(() => vi.advanceTimersByTimeAsync(ASK_AGAIN_MS - 1000));
  expect(asked()).toEqual(["GET the words", "GET the words"]);
  await run(() => vi.advanceTimersByTimeAsync(1000));
  await waitFor(() => asked().length === 4);
  expect(box()).toBe("the words");
});

it("has the server keep a message that only an unstored box has, until it was sent", async () => {
  stores = false;
  const names = new Set<string | null>();
  const working = answer;
  answer = (request, id) => {
    if (request.method === "GET") names.add(request.query.get("page"));
    return working(request, id);
  };
  await open("the words");
  await waitFor(() => asked().length === 2);
  expect(box()).toBe("the words");
  // Taken again with each list, so no other page has it meanwhile.
  await run(() => offer(listOf(["the words"])));
  await waitFor(() => asked().length === 3);
  expect(asked()).toEqual(["GET the words", "GET the words", "GET the words"]);
  expect(names).toEqual(new Set([`${sessionStorage.getItem("penguin.takesBackAs")}-unstored`]));

  // After a reload it is there again.
  await unmountAll();
  await open("the words");
  await waitFor(() => asked().length === 5);
  expect(box()).toBe("the words");

  await run(sent);
  await run(() => offer(listOf(["the words"])));
  await waitFor(() => asked().length === 6);
  expect(asked().at(-1)).toBe("DELETE the words");
});

it("keeps the browser's other windows off a message that only an unstored box has", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  browserLocks();
  const names = new Set<string | null>();
  const working = answer;
  answer = (request, id) => {
    if (request.method === "GET") names.add(request.query.get("page"));
    return working(request, id);
  };
  const boxes = () => [...document.querySelectorAll("textarea")].map((one) => one.value);
  stores = false;
  const besideTool = await open("the words");
  await waitFor(() => asked().length === 2);

  stores = true;
  await open("the words");
  await settle();
  expect(boxes()).toEqual(["the words", ""]);
  expect(asked()).toEqual(["GET the words", "GET the words"]);

  await besideTool.unmount();
  const before = asked().length;
  await run(() => vi.advanceTimersByTimeAsync(ASK_AGAIN_MS));
  await waitFor(() => asked().length === before + 2);
  expect(asked().slice(before)).toEqual(["GET the words", "DELETE the words"]);
  expect(boxes()).toEqual(["the words"]);
  // One name for all of them: the server would keep another one waiting for minutes.
  expect(names).toEqual(new Set([localStorage.getItem("penguin.takesBackAs")]));
});

it("lets the other windows have a message once it was sent from an unstored box", async () => {
  browserLocks();
  stores = false;
  await open("the words");
  await waitFor(() => asked().length === 2);
  expect(await free()).toBe(false);
  await run(sent);
  await run(() => offer(listOf(["the words"])));
  await waitFor(() => asked().at(-1) === "DELETE the words");
  await settle();
  expect(await free()).toBe(true);
});

it("waits for the message that the box was opened with", async () => {
  const mark = { sentAt: "2026-12-23T10:00:00.000Z", text: "on its way", body: "on its way" };
  localStorage.setItem(
    sessionDraftKey(ADMIN_ME.user.userId, SESSION),
    JSON.stringify({ text: "on its way", sending: mark }),
  );
  onItsWay = { sendWaiting: true };
  await open("came back");
  await waitFor(() => box() === "on its way");
  await settle();
  expect(asked()).toEqual([]);
  // The transcript has it now: it leaves the box, and the other one comes.
  await run(() => goOn({ alreadySent: mark, onAlreadySent: (gone) => draft.discard(gone) }));
  await waitFor(() => asked().length === 2);
  expect(box()).toBe("came back");
  expect(stored().text).toBe("came back");
});

it("puts a file into the box once", async () => {
  const notes = { fileName: "notes.txt", dataUrl: "data:text/plain;base64,bm90ZXM=" };
  answer = ({ method }, id) =>
    method === "GET"
      ? json({ text: id, images: [], files: [notes] })
      : new Response(null, { status: 204 });
  await open("one", "two");
  await waitFor(() => asked().length === 4);
  expect(box()).toBe("one\ntwo");
  expect(document.body.textContent!.split("notes.txt")).toHaveLength(2);
});

it("puts nothing of a message back that was sent, a picture alone included", async () => {
  const picture = "data:image/png;base64,iVBORw0KGgo=";
  answer = ({ method }) => {
    if (method === "GET") return json({ text: "", images: [picture], files: [] });
    throw new TypeError("the line is dead");
  };
  const shown = () => document.querySelectorAll(`img[src="${picture}"]`).length;
  await open("a picture");
  await waitFor(() => asked().length === 2);
  expect(shown()).toBe(1);
  await run(sent);
  await unmountAll();

  answer = () => new Response(null, { status: 204 });
  await open("a picture");
  await waitFor(() => asked().length === 3);
  expect(asked().at(-1)).toBe("DELETE a picture");
  expect(shown()).toBe(0);
  await waitFor(
    () => localStorage.getItem(sessionDraftKey(ADMIN_ME.user.userId, SESSION)) === null,
  );
});
