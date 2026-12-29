// @vitest-environment jsdom
/**
 * The new-chat defaults write twice for one Save: the block, then the default model. A choice made
 * while they run stays, unsaved, also when it is the old stored value again and the page has taken
 * over the first answer before the second one is there.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { hasUnsaved } from "@prismshadow/penguin-ui";
import {
  setActiveStrings,
  zh,
  en,
  AuthProvider,
  MachinesProvider,
  ProjectProvider,
  SessionsProvider,
} from "@prismshadow/penguin-web/internal";
import { ChatDefaultsSection } from "@prismshadow/penguin-library-project/web/projects/project-dialogs/chat-defaults-section";
import { projectSettingsServer } from "@prismshadow/penguin-web/test-helpers/project-settings";
import {
  button,
  click,
  mount,
  run,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const model = (modelId: string) => ({ provider: "custom", modelId });
/** One with a key: only those can be chosen. */
const listed = (modelId: string) => ({
  ...model(modelId),
  credential: { apiKeyMasked: "sk-***" },
});
const mode = (id: string) => en.chat.approvalModeNames[id]!;

const approval = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="listbox"]')].find(
    (b) =>
      b.getAttribute("aria-label") === en.chat.approvalMode ||
      [...b.labels].some((l) => l.textContent?.includes(en.chat.approvalMode)),
  )!;
/** The mode's id, by the name the list shows. */
const shown = () =>
  ["always-ask", "read-only", "allow-all", "deny-all"].find((id) =>
    approval().textContent?.includes(mode(id)),
  );
/** Picks a mode in the open list, pressed as a mouse does. */
const choose = async (id: string) => {
  await click(approval());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((el) =>
    el.textContent?.includes(mode(id)),
  )!;
  await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
  await run(() => option.dispatchEvent(new MouseEvent("click", { bubbles: true })));
};

/** Holds each write until it is let go, the earlier one first. */
function holdWrites() {
  const waiting: (() => void)[] = [];
  const answer = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    if ((init?.method ?? "GET") !== "GET") {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    return answer(input, init);
  });
  return {
    waits: () => waiting.length === 1,
    letGo: () => run(() => waiting.shift()!()),
  };
}

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it.each(["always-ask", "deny-all"])("keeps %s, chosen while both writes run", async (since) => {
  const server = projectSettingsServer(undefined, {
    chatDefaults: { approvalMode: "always-ask" },
    models: {
      providers: {},
      models: [listed("m-1"), listed("m-2")],
      defaultModel: model("m-1"),
    } as never,
  });
  const section = h(ChatDefaultsSection, { projectId: "p1", isOwner: true });
  await mount(
    h(
      MemoryRouter,
      null,
      h(
        AuthProvider,
        null,
        h(ProjectProvider, null, h(MachinesProvider, null, h(SessionsProvider, null, section))),
      ),
    ),
  );
  const withText = (selector: string, text: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find((el) =>
      el.textContent?.includes(text),
    );
  await waitFor(() => withText("button", "m-1") !== undefined);
  await click(withText("button", "m-1")!);
  await waitFor(() => withText('[role="option"]', "m-2") !== undefined);
  await click(withText('[role="option"] button', "m-2")!);
  await waitFor(
    () =>
      withText('[role="option"]', "m-2") === undefined && withText("button", "m-2") !== undefined,
  );
  await choose("read-only");

  const writes = holdWrites();
  await click(button(en.common.save));
  await waitFor(writes.waits);
  await choose(since);
  await writes.letGo();
  await waitFor(writes.waits);
  expect(shown()).toBe(since);
  await writes.letGo();
  await waitFor(() => !button(en.common.save).disabled);
  expect(server.defaultsPuts()).toMatchObject([{ approvalMode: "read-only" }]);
  expect(shown()).toBe(since);
  expect(hasUnsaved()).toBe(true);
});
