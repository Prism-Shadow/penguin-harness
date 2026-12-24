// @vitest-environment jsdom
/**
 * Clean up old chats as the person meets it (plugins/storage/src/web/storage-sessions-dialog.tsx),
 * against the fetch fake answering the storage list and the batch delete. What goes here is gone
 * for good, so:
 *
 * - it opens on what was idle for 30 days with nothing chosen, and its button waits;
 * - the button names the count and the size, and one press over the list chooses every row shown;
 * - the confirm names them again; above ten, its button waits until the count is typed, and it asks
 *   anew each time it opens;
 * - nothing can be deleted from the change of a filter until its list has landed, so the question
 *   never changes under the reader's eyes;
 * - a chat pinned in the sidebar says so, and the one press over the list leaves it out.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it, vi } from "vitest";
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
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";

const toasts = vi.hoisted(() => [] as string[]);
vi.mock("@prismshadow/penguin-ui", async (original) => ({
  ...(await original<typeof import("@prismshadow/penguin-ui")>()),
  toastSuccess: (text: string) => toasts.push(text),
  toastError: (text: string) => toasts.push(`error: ${text}`),
}));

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
const AS_OF = "2026-10-05T12:00:00.000Z";
/** Used since they were listed: the fake server keeps them. */
let usedAgain: string[] = [];
/** The fake server cannot delete these. */
let stuck: string[] = [];

/** A later list request waits for this. */
let held: Promise<void> | null = null;

async function open(rows: StorageSessionRow[]) {
  fetch = stubFetch(async (request) => {
    if (request.path === "/api/me/storage/sessions") {
      if (held !== null) await held;
      return json({
        sessions: rows,
        total: rows.length,
        totalBytes: 0,
        truncated: false,
        asOf: AS_OF,
      });
    }
    if (request.path === "/api/me/archived-sessions/delete") {
      const n = (request.body as { sessionIds: string[] }).sessionIds.length;
      return json({
        done: n - usedAgain.length - stuck.length,
        missing: [],
        ...(usedAgain.length > 0 ? { kept: usedAgain } : {}),
        ...(stuck.length > 0 ? { failed: stuck } : {}),
      });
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

afterEach(async () => {
  usedAgain = [];
  stuck = [];
  held = null;
  localStorage.clear();
  toasts.length = 0;
  await unmountAll();
});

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
    expect(deletes()).toEqual([{ sessionIds: ["s-1", "s-3"], until: AS_OF }]);
  });

  it("says that a chat used since it was listed was kept", async () => {
    await open([row(1), row(2), row(3)]);
    usedAgain = ["s-2"];
    await click(button(chats().selectShown(3)));
    await click(footButton());
    await click(inConfirm(chats().confirmDelete(3)));
    await waitFor(() => toasts.length > 0);
    expect(toasts).toEqual([chats().outcome(2, 1, 0, 0)]);
  });

  it("says how many went and how many stayed when some could not be deleted", async () => {
    await open([row(1), row(2), row(3)]);
    stuck = ["s-3"];
    await click(button(chats().selectShown(3)));
    await click(footButton());
    await click(inConfirm(chats().confirmDelete(3)));
    await waitFor(() => toasts.length > 0);
    expect(toasts).toEqual([`error: ${chats().outcome(2, 0, 0, 1)}`]);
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

  it("deletes nothing while the rows are not those of the filters shown", async () => {
    await open([row(1), row(2), row(3)]);
    await click(boxes()[0]!);
    expect(footButton().disabled).toBe(false);
    let land = () => {};
    held = new Promise((done) => (land = done));
    const days = document.querySelector<HTMLInputElement>('input[type="number"]')!;
    // Off from the first key, before the wait for typing to rest is over.
    await type(days, "60");
    expect(footButton().disabled).toBe(true);
    const lists = () => fetch.requests.filter((r) => r.path === "/api/me/storage/sessions").length;
    await waitForMotion(() => lists() === 2);
    expect(footButton().disabled).toBe(true);
    await click(footButton());
    expect(dialogs()).toHaveLength(0);
    land();
    await waitFor(() => !footButton().disabled);
    await type(days, "0");
    expect(footButton().disabled).toBe(true);
  });

  it("marks a pinned chat, and leaves it to be ticked by itself", async () => {
    localStorage.setItem("penguin.pinnedSessions.p", JSON.stringify(["s-2"]));
    await open([row(1), row(2), row(3)]);
    const label = boxes()[1]!.closest("label")!;
    expect(label.textContent).toContain(chats().pinned);
    expect(boxes()[0]!.closest("label")!.textContent).not.toContain(chats().pinned);
    await click(button(chats().selectShown(2)));
    expect(chosen()).toBe(2);
    await click(boxes()[1]!);
    expect(chosen()).toBe(3);
    await click(button(S.storage.deselectAllOf(chats().group)));
    expect(chosen()).toBe(0);
  });
});
