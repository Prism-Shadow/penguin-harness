// @vitest-environment jsdom
/**
 * Messages no run delivered come back into the message box, and the server keeps each of them
 * until this browser has it.
 *
 * - Given several of them, they stand in the box in the order they were typed, over what is there.
 * - Given one, the server is asked to let it go only once the stored draft holds it.
 * - Given a page that goes away while it reads one, nothing is asked to be let go, and the next
 *   page has it.
 * - Given a page that went away after it had it and before the server heard so, the next page shows
 *   it once and tells the server.
 * - Given one whose words were sent on before the server heard that they were taken, the next page
 *   tells the server and leaves the box empty.
 * - Given one that is refused (another person's, or gone), the box stays as it is, without a word.
 * - Given a server that knows only the one request that hands over and removes, that one is used.
 */
import { createElement as h, type ComponentProps } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, LocaleProvider } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import {
  loadDraft,
  sessionDraftKey,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { useReturnedMessages } from "@prismshadow/penguin-library-session/web/chat/use-returned-messages";
import { useSessionDraft } from "@prismshadow/penguin-library-session/web/chat/use-session-draft";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch, FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

type Props = ComponentProps<typeof ChatInput>;

const SESSION = "s-stopped";

let draft: ReturnType<typeof useSessionDraft>;
/** The composer of a conversation, with its stored draft, as the chat page puts them together. */
function Composer({ offered }: { offered: readonly string[] }) {
  draft = useSessionDraft(SESSION);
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
    initialText: draft.initial.text,
    onTextChange: draft.onTextChange,
    returnedSteering: offered.map((id) => ({ id, text: id, images: 0, files: 0 })),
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

let net: FakeFetch;
/** Answers a request about one of the messages; the rest is the app's own. */
let answer: (request: FetchRequest, id: string) => Response | Promise<Response>;
const asked = () =>
  net.requests
    .filter(({ path }) => path.includes("/steer/"))
    .map(({ method, path }) => `${method} ${decodeURIComponent(path.split("/").at(-1)!)}`);

beforeEach(() => {
  stubLocalStorage(memoryStorage());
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
  await unmountAll();
  vi.unstubAllGlobals();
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
  draft.discard();
  await unmountAll();

  answer = taken;
  await open("the words");
  await waitFor(() => asked().length === 4);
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
