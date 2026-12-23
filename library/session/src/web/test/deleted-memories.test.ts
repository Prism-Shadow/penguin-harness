// @vitest-environment jsdom
/**
 * The card of the memories a conversation changed, against what became of them since
 * (use-memory-listing.ts, memory-changes-card.tsx).
 *
 * - Given a conversation shown before, the card is without a memory deleted since in its first
 *   frame, before the listing is read again.
 * - Given a listing that says so while the card is on the screen, the card keeps its rows until it
 *   is off it.
 * - Given a deleted memory that a later Task wrote again, the card lists it, before the listing is
 *   read again.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LocaleProvider, type MemoryChangeRow } from "@prismshadow/penguin-web/internal";
import { MemoryChangesCard } from "@prismshadow/penguin-library-session/web/chat/memory-changes-card";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import {
  useDeletedMemories,
  useMemoryListing,
} from "@prismshadow/penguin-library-session/web/chat/use-memory-listing";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const ROWS: MemoryChangeRow[] = [
  { scope: "user", file: "kept.md", op: "write", atMs: 1 },
  { scope: "user", file: "gone.md", op: "write", atMs: 1 },
];

function Page({ rows }: { rows: MemoryChangeRow[] }) {
  const listing = useMemoryListing("p", "a1", null, true, rows, "s1");
  const deletedKeys = useDeletedMemories(listing, rows, "me:project", "s1");
  return h(MemoryChangesCard, { rows, ...(deletedKeys && { deletedKeys }) });
}
const open = (rows = ROWS) => mount(h(LocaleProvider, null, h(Page, { rows })));
const text = () => document.body.textContent ?? "";
const listed = (names: string[]) => () =>
  json([
    {
      info: { scopeKey: "user", kind: "user" },
      files: names.map((name) => ({ name, title: name, description: "", size: 1, files: [] })),
      orphanFiles: [],
    },
  ]);

/** Puts the card on the screen or off it. */
let show = (_onScreen: boolean): void => {};

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(told: (entries: { isIntersecting: boolean }[]) => void) {
        show = (isIntersecting) => told([{ isIntersecting }]);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.unstubAllGlobals();
});

it("keeps the rows on the screen and leaves the deleted one out once they are off it", async () => {
  stubFetch(listed(["kept.md"]));
  await open();
  await settle();
  expect(text()).toContain("gone.md");
  await act(async () => show(false));
  expect(text()).toContain("kept.md");
  expect(text()).not.toContain("gone.md");
});

/** Visits the page once with the memory gone, and leaves it before the server answers again. */
async function visited() {
  const fake = stubFetch(listed(["kept.md"]));
  const visit = await open();
  await waitFor(() => fake.requests.length === 1);
  await settle();
  await visit.unmount();
  fake.answer(() => new Promise<Response>(() => {}));
}

it("is without the deleted memory from the first frame when it is shown again", async () => {
  await visited();
  await open();
  expect(text()).toContain("kept.md");
  expect(text()).not.toContain("gone.md");
});

it("lists the deleted memory again once a later Task wrote it", async () => {
  await visited();
  await open([ROWS[0]!, { ...ROWS[1]!, atMs: 2 }]);
  expect(text()).toContain("gone.md");
});
