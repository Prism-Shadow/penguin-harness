// @vitest-environment jsdom
/**
 * Messages no run delivered come back into the message box.
 *
 * - Given several, they stand in the box, and in the stored draft, in the order they were typed,
 *   over what is there.
 * - Given one that is not there to be taken, because another member sent it, the others come back.
 * - Given a page opened again while the message it shows is on its way, one that comes back waits
 *   until that has gone.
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
    onRecallSteering: async (id: string) => {
      asked.push(id);
      return id === HERS ? null : { text: id, images: [], files: [] };
    },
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
const WORDS = ["first thing", "second thing", "third thing"];
const HERS = "another member's";
/** The messages the page asked for. */
let asked: string[];

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  post = async () => true;
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  asked = [];
  stubFetch(({ path }) =>
    path === "/api/me"
      ? json(ADMIN_ME)
      : path === "/api/me/prefs"
        ? json({ prefs: {} })
        : apiError(404, "not_found"),
  );
});

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const store = (text: string) =>
  localStorage.setItem(sessionDraftKey(ADMIN_ME.user.userId, SESSION), JSON.stringify({ text }));

it("puts them back in order over what is in the box", async () => {
  store("typed since");
  await open(WORDS[0]!, HERS, WORDS[1]!, WORDS[2]!);
  const all = [...WORDS, "typed since"].join("\n");
  await waitFor(() => box() === all);
  await settle();
  expect(asked).toHaveLength(4);
  expect(stored().text).toBe(all);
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
  await settle();
  expect(asked).toEqual([]);
  expect(box()).toBe("on its way");
  await run(() => gone.resolve(true));
  await waitFor(() => box() === WORDS.join("\n"));
});
