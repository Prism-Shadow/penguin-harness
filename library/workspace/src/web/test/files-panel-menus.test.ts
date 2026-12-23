// @vitest-environment jsdom
/**
 * The Files panel's right-click menus on the panel itself, over a Session's Workspace that holds one
 * folder with one text file.
 *
 * - Rename and New text file put the focus in their field, with the name selected up to its
 *   extension, and Escape gives the focus back to the row the menu was opened on.
 * - Words selected in the preview are what a right-click on them copies with C; the word a Mac
 *   selects by the right-click itself is not, and C copies the path then.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { AuthProvider, S } from "@prismshadow/penguin-web/internal";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  click,
  dialogs,
  menuItem,
  mount,
  pressEscape,
  unmountAll,
  waitFor,
  waitForMotion,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

const FOLDER = "docs";
const FILE = "docs/plan.md.txt";
let session = 0;
let copied: string[] = [];

const treeRow = (path: string) => document.querySelector<HTMLElement>(`[data-tree-path="${path}"]`);
const line = () => document.querySelector<HTMLElement>('[data-slot="source-code"] .line');

beforeEach(async () => {
  const id = `session-menus-${(session += 1)}`;
  const base = `/api/sessions/${id}/files`;
  stubFetch(({ method, path, query }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path === base && method === "GET") {
      const dir = query.get("path") ?? "";
      const entry = { sizeBytes: 20, mtime: "2026-10-29T00:00:00Z" };
      return json({
        path: dir,
        entries:
          dir === ""
            ? [{ ...entry, name: FOLDER, kind: "dir" }]
            : [{ ...entry, name: "plan.md.txt", kind: "file" }],
      });
    }
    if (path === `${base}/content` && method === "GET")
      return new Response("first line\n", {
        headers: { "content-type": "text/plain", etag: 'W/"1"' },
      });
    return apiError(404, "not_found");
  });
  await mount(
    h(
      AuthProvider,
      null,
      h(
        SignedIn,
        null,
        h(WorkspaceBrowser, { scope: { kind: "session", sessionId: id }, active: true }),
      ),
    ),
  );
  await waitFor(() => treeRow(FOLDER) !== null);
  await click(treeRow(FOLDER)!);
  await waitFor(() => treeRow(FILE) !== null);
  copied = [];
  // The copy command, on what the clipboard helper has selected for it.
  Object.assign(document, {
    execCommand: () => copied.push(window.getSelection()!.toString()) > 0,
  });
});

afterEach(async () => {
  await unmountAll();
  Reflect.deleteProperty(document, "execCommand");
  vi.unstubAllGlobals();
});

const mouse = (type: string, over: MouseEventInit = {}) =>
  new MouseEvent(type, { bubbles: true, cancelable: true, button: 2, ...over });

const rightClick = (element: Element, between = () => {}) =>
  act(async () => {
    element.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 2 }));
    between();
    element.dispatchEvent(mouse("contextmenu"));
  });

describe("a dialog a file's menu opens", () => {
  it.each([
    ["Rename", FILE, () => S.files.renameTitle, FILE, "plan.md"],
    ["New text file", FOLDER, () => S.files.newTextFile, "untitled.txt", "untitled"],
  ])("%s selects the name, and gives the focus back", async (_name, on, entry, value, selected) => {
    const row = treeRow(on)!.closest<HTMLElement>('[role="treeitem"]')!;
    await act(async () => row.focus());
    expect(document.activeElement).toBe(row);
    await rightClick(treeRow(on)!);
    await click(menuItem(entry()));
    await waitForMotion(() => document.activeElement instanceof HTMLInputElement);
    const field = document.activeElement as HTMLInputElement;
    expect(field.value).toBe(value);
    expect(field.value.slice(field.selectionStart!, field.selectionEnd!)).toBe(selected);
    await pressEscape();
    await waitForMotion(() => dialogs().length === 0);
    await waitForMotion(() => document.activeElement === row);
    expect(document.activeElement).toBe(row);
  });
});

describe("a right-click in the preview", () => {
  const select = (element: Element) => window.getSelection()!.selectAllChildren(element);
  beforeEach(async () => {
    await click(treeRow(FILE)!);
    await waitFor(() => line()?.textContent === "first line");
    // jsdom lays nothing out, so every point is on the first line's words.
    Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
    Object.assign(document, {
      caretPositionFromPoint: () => ({ offsetNode: line()!, offset: 0 }),
    });
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "caretPositionFromPoint");
    Reflect.deleteProperty(Range.prototype, "getBoundingClientRect");
  });
  const pressC = () =>
    act(async () => {
      const menu = document.querySelector('[role="menu"]')!;
      menu.dispatchEvent(new KeyboardEvent("keydown", { key: "c", code: "KeyC", bubbles: true }));
    });

  it("on selected words copies them with C", async () => {
    select(line()!);
    await rightClick(line()!);
    await pressC();
    expect(copied).toEqual(["first line"]);
  });

  it("copies the path with C where only the right-click itself selected a word", async () => {
    await rightClick(line()!, () => select(line()!));
    await pressC();
    expect(copied).toEqual([FILE]);
    expect(window.getSelection()!.isCollapsed).toBe(true);
  });
});
