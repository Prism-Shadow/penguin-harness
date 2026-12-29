// @vitest-environment jsdom
/**
 * The storage plugin's two parts of Settings › Storage & backup as they read (storage-section.tsx),
 * against the fetch fake answering the usage and what can be freed.
 *
 * - Given an admin's usage (it carries the whole data root), its folder is the data root, and the
 *   Projects of other users are one row with their count.
 * - Given a member's usage, the total is said to be their Projects', whose folders are listed; in a
 *   browser's session (`/api/me` says `password`) there is no button to show a folder, and in the
 *   desktop app's own window (`desktop`) there is one per folder, which asks the server to show
 *   that Project's folder.
 * - Each way to make room is a row that opens its own page, the archived chats the app's.
 * - Before a first measurement has ended no number is shown, and when it fails the page says why.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import { createElement as h, type ReactNode } from "react";
import type { StorageFreeable, StorageUsage } from "../../src/types";
import { StorageByProject, StorageSection } from "../../src/web/storage-section";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  hasButton,
  mount,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";

/** A settings section's heading (the kit's InsetGroupLabel), whatever its level. */
const SECTION_HEADING = '[data-slot="inset-group-label"]';

const GB = 1024 ** 3;
const ZERO = {
  traces: 0,
  agentState: 0,
  workspaces: 0,
  scratchpads: 0,
  caches: 0,
  logs: 0,
  plugins: 0,
  other: 0,
};

function project(projectId: string, bytes: number) {
  return {
    projectId,
    name: projectId,
    path: `/srv/penguin/${projectId}`,
    bytes,
    categories: { ...ZERO, traces: bytes },
    agents: [],
  };
}

const MEMBER: StorageUsage = {
  measuredAt: "2026-11-19T08:00:00.000Z",
  measuring: false,
  bytes: 3 * GB,
  categories: { ...ZERO, traces: 3 * GB },
  projects: [project("docs", 2 * GB), project("notes", 1 * GB)],
};

const ADMIN: StorageUsage = {
  ...MEMBER,
  server: {
    root: "/srv/penguin",
    bytes: 5 * GB,
    categories: { ...ZERO, traces: 4 * GB, logs: 1 * GB },
    otherProjects: { count: 2, bytes: 1 * GB },
    entries: [{ name: "logs", category: "logs", bytes: 1 * GB }],
  },
};

const FREEABLE: StorageFreeable = {
  temporary: { count: 3, bytes: 2 * GB },
  oldChats: { olderThanDays: 30, count: 4, bytes: GB },
};

let fetch: FakeFetch;

/** Opens the page on `usage`, in a window whose session `/api/me` names (a browser's by default). */
async function open(usage: StorageUsage, sessionVia = "password") {
  fetch = stubFetch((request) => {
    if (request.path === "/api/me") return json({ sessionVia });
    if (request.path === "/api/me/storage") return json(usage);
    if (request.path === "/api/me/storage/freeable") return json(FREEABLE);
    if (request.path === "/api/me/storage/reveal") return new Response(null, { status: 204 });
    return apiError(404, "not_found");
  });
  const { container } = await mount(page());
  await waitFor(() => container.querySelector(SECTION_HEADING) !== null);
  return { container };
}

/** What Settings hands the page: where it was sent, and what is kept while it is away. */
let sent: (string | null)[] = [];
let kept = new Map<string, unknown>();
let keptBelow = new Map<string, unknown>();
const page = () => {
  const props = {
    openPage: (key: string) => void sent.push(`page:${key}`),
    openSubPage: (name: string | null) => void sent.push(name),
    foot: (content: ReactNode) => content,
  };
  return h(
    LocaleProvider,
    null,
    h(StorageSection, { ...props, kept }),
    h(StorageByProject, { ...props, kept: keptBelow }),
  );
};
/** Someone else's visit, or the app loaded again. */
const forget = () => {
  kept = new Map();
  keptBelow = new Map();
};

const headings = (container: HTMLElement) =>
  [...container.querySelectorAll(SECTION_HEADING)].map((x) => x.textContent);

const text = (container: HTMLElement) => container.textContent ?? "";
afterEach(async () => {
  await unmountAll();
  sent = [];
  forget();
});

describe("the Storage page", () => {
  it("labels the first measurement and only shows numbers after a completed result", async () => {
    const initial = Promise.withResolvers<StorageUsage>();
    fetch = stubFetch(async () => json(await initial.promise));
    const { container } = await mount(page());
    const status = () => container.querySelector('[role="status"]')?.getAttribute("aria-label");
    expect(status()).toBe(S.storage.firstMeasurement);
    expect(text(container)).not.toContain("0 B");
    initial.resolve({ ...MEMBER, measuredAt: null, measuring: true, bytes: 0, categories: ZERO });
    await waitFor(() => headings(container).includes(S.storage.free.title));
    expect(status()).toBe(S.storage.firstMeasurement);
    expect(text(container)).not.toContain("0 B");
    expect(text(container)).not.toContain("docs");
    await unmountAll();
    forget();
    const zero = await open({ ...MEMBER, measuring: true, bytes: 0, categories: ZERO });
    expect(text(zero.container)).toContain("0 B");
    expect(headings(zero.container)).toContain(S.storage.byProject);
    expect(text(zero.container)).not.toContain(S.storage.firstMeasurement);
  });

  it("says why there is no number in the place of the numbers, and measures again on Refresh", async () => {
    let refreshed = false;
    fetch = stubFetch((request) => {
      if (request.path === "/api/me") return json({ sessionVia: "password" });
      if (request.path.endsWith("/freeable")) return json(FREEABLE);
      if (request.path === "/api/me/storage/refresh") refreshed = true;
      return json(refreshed ? MEMBER : { ...MEMBER, measuredAt: null, error: "disk gone" });
    });
    const { container } = await mount(page());
    await waitFor(() => container.querySelector('[role="alert"]') !== null);
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(
      S.storage.measureFailed("disk gone"),
    );
    expect(headings(container)).toContain(S.storage.free.title);
    await click(button(S.storage.refresh));
    await waitFor(() => text(container).includes("docs"));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("lets a failed first read retry in the panel", async () => {
    const retry = Promise.withResolvers<Response>();
    let calls = 0;
    fetch = stubFetch((request) => {
      if (request.path === "/api/me") return json({ sessionVia: "password" });
      if (request.path.endsWith("/freeable")) return json(FREEABLE);
      return ++calls === 1 ? apiError(500, "first_read_failed") : retry.promise;
    });
    const { container } = await mount(page());
    await waitFor(() => container.querySelector('[role="alert"]') !== null);
    await click(button(S.storage.refresh));
    expect(container.querySelector('[role="status"]')?.getAttribute("aria-label")).toBe(
      S.storage.firstMeasurement,
    );
    retry.resolve(json(MEMBER));
    await waitFor(() => headings(container).includes(S.storage.byProject));
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows an admin the whole data root, and other users' Projects as one row", async () => {
    const { container } = await open(ADMIN);
    expect(text(container)).not.toContain(S.storage.mineMeasuredAt("").split(/[，,]/)[0]);
    expect(text(container)).toContain("/srv/penguin");
    expect(text(container)).not.toContain("/srv/penguin/docs");
    expect(text(container)).toContain(S.storage.otherProjects(2));
  });

  it("shows a member their Projects' folders, with Show in folder only in the desktop window", async () => {
    const browser = await open(MEMBER);
    expect(text(browser.container)).toContain(S.storage.mineMeasuredAt("").split(/[，,]/)[0]);
    expect(text(browser.container)).toContain("/srv/penguin/docs");
    expect(text(browser.container)).toContain("/srv/penguin/notes");
    // The window's kind has been asked and answered: the button's absence is the answer's.
    await waitFor(() => fetch.requests.some((r) => r.path === "/api/me"));
    await settle();
    expect(hasButton(S.storage.reveal)).toBe(false);
    await unmountAll();
    forget();

    await open(MEMBER, "desktop");
    await waitFor(() => hasButton(S.storage.reveal));
    const reveal = [...document.querySelectorAll("button")].filter(
      (b) => b.getAttribute("aria-label") === S.storage.reveal,
    );
    expect(reveal).toHaveLength(2);
    await click(reveal[0]!);
    const asked = fetch.requests.filter((r) => r.path === "/api/me/storage/reveal");
    expect(asked.map((r) => r.body)).toEqual([{ projectId: "docs" }]);
  });

  it("opens each way to make room on a page of its own, with what it can give back", async () => {
    const { container } = await open(MEMBER);
    await waitFor(() => text(container).includes(S.storage.free.amount("2 GB")));
    expect(text(container)).toContain(S.storage.free.amount("1 GB"));
    const old = [...container.querySelectorAll("button")].find((b) =>
      b.textContent!.startsWith(S.storage.free.oldChats),
    )!;
    expect(old.textContent).toBe(`${S.storage.free.oldChats}4`);
    await click(button(S.storage.free.review));
    await click(old);
    await click(button(S.storage.free.allChatsLabel));
    await click(button(S.storage.free.openArchived));
    expect(sent).toEqual(["temporary-files", "old-chats", "all-chats", "page:archived"]);
  });
});
