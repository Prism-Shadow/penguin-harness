// @vitest-environment jsdom
/**
 * Clean up old chats as the person meets it (plugins/storage/src/web/storage-sessions-dialog.tsx),
 * against the fetch fake answering the storage list and the batch delete. What goes here is gone
 * for good, so:
 *
 * - it opens on what was idle for 30 days with nothing chosen, and its button waits;
 * - the button names the count and the size, and one press over the list chooses every row shown;
 * - the confirm names them again; above ten, its button waits until the count is typed, and it asks
 *   anew each time it opens.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import type { StorageSessionRow } from "../../src/types";
import { formatSize } from "../../src/web/storage-format";
import { StorageOldChatsReview } from "../../src/web/storage-sessions-dialog";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  dialogs,
  mount,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";

const MB = 1024 ** 2;
/** Read when used: the words are those of the language on screen. */
const chats = () => S.storage.chats;

function row(n: number, running = false): StorageSessionRow {
  return {
    sessionId: `s-${n}`,
    projectId: "p",
    projectName: "Docs",
    agentId: "a",
    agentName: "Writer",
    title: `Chat ${n}`,
    createdAt: "2026-09-01T00:00:00.000Z",
    lastActiveAt: "2026-09-02T00:00:00.000Z",
    archived: n % 2 === 0,
    running,
    traceBytes: MB,
  };
}

let fetch: FakeFetch;

async function open(rows: StorageSessionRow[]) {
  fetch = stubFetch((request) => {
    if (request.path === "/api/me/storage/sessions") {
      return json({ sessions: rows, total: rows.length, totalBytes: 0, truncated: false });
    }
    if (request.path === "/api/me/archived-sessions/delete") {
      return json({ done: (request.body as { sessionIds: string[] }).sessionIds.length });
    }
    return apiError(404, "not_found");
  });
  await mount(
    h(
      LocaleProvider,
      null,
      h(StorageOldChatsReview, {
        openPage: () => undefined,
        openSubPage: () => undefined,
        kept: new Map(),
        foot: (content) => content,
      }),
    ),
  );
  await waitFor(() => boxes().length > 0);
}

const boxes = () => [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')];
const chosen = () => boxes().filter((b) => b.getAttribute("aria-checked") === "true").length;
const footButton = () =>
  document.querySelector<HTMLButtonElement>('[data-slot="storage-review-foot"] button')!;
const deletes = () =>
  fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete").map((r) => r.body);
const inConfirm = (label: string) =>
  [...dialogs().at(-1)!.querySelectorAll("button")].find((b) => b.textContent === label)!;

afterEach(unmountAll);

describe("clean up old chats", () => {
  it("opens on 30 days without activity, with nothing chosen", async () => {
    await open([row(1), row(2), row(3)]);
    const asked = fetch.requests.find((r) => r.path === "/api/me/storage/sessions")!;
    expect(Object.fromEntries(asked.query)).toMatchObject({ listing: "all", olderThanDays: "30" });
    expect(chosen()).toBe(0);
    expect(footButton().textContent).toBe(chats().deleteChosen(0, ""));
    expect(footButton().disabled).toBe(true);
  });

  it("names the count and the size on the button, and again in the confirm", async () => {
    await open([row(1), row(2), row(3)]);
    await click(boxes()[0]!);
    await click(boxes()[2]!);
    expect(footButton().textContent).toBe(chats().deleteChosen(2, formatSize(2 * MB)));
    await click(footButton());
    expect(dialogs().at(-1)!.textContent).toContain(chats().confirmTitle(2));
    expect(dialogs().at(-1)!.querySelector("input")).toBeNull();
    expect(deletes()).toEqual([]);
    await click(inConfirm(chats().confirmDelete(2)));
    await waitFor(() => deletes().length > 0);
    expect(deletes()).toEqual([{ sessionIds: ["s-1", "s-3"] }]);
  });

  it("chooses all it shows in one press, and asks for the count above ten", async () => {
    await open([...Array.from({ length: 11 }, (_, i) => row(i + 1)), row(12, true)]);
    await click(button(chats().selectShown(11)));
    expect(chosen()).toBe(11);
    await click(footButton());
    const yes = () => inConfirm(chats().confirmDelete(11)) as HTMLButtonElement;
    const field = () => dialogs().at(-1)!.querySelector("input")!;
    expect(yes().disabled).toBe(true);
    await type(field(), "11");
    expect(yes().disabled).toBe(false);
    // Asked again, it wants the count again.
    await click(inConfirm(S.storage.cancel));
    await waitFor(() => dialogs().length === 0);
    await click(footButton());
    expect(field().value).toBe("");
    await type(field(), "10");
    expect(yes().disabled).toBe(true);
    expect(deletes()).toEqual([]);
  });
});
