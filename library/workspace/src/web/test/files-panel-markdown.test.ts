// @vitest-environment jsdom
/**
 * A rendered Markdown file in the Files panel (library/workspace/src/web/workspace-browser.tsx), against
 * a Session's Workspace behind the package's fetch fake that keeps one Markdown file.
 *
 * - Given a rendered Markdown file with an image and a link, when the panel renders again for
 *   something that is not the file, the image and the link on screen are the elements that were
 *   there: the text is not parsed again and nothing in it is rebuilt.
 * - Given a Markdown file, when the view switches between rendered and source, there is one Edit
 *   button on screen in both, and it is the same button in the same place; pressed from either
 *   view, it opens the source editor.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { AuthProvider, S } from "@prismshadow/penguin-web/internal";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

const SESSION = "session-markdown";
const FILE = "notes.md";
const TEXT =
  "# Notes\n\nA picture: ![diagram](img/diagram.png)\n\nSee [the other file](other.md).\n";

function disk(): void {
  stubFetch(async ({ method, path, query }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    const base = `/api/sessions/${SESSION}/files`;
    if (path === base && method === "GET") {
      return json({
        path: query.get("path") ?? "",
        entries: [
          { name: FILE, kind: "file", sizeBytes: TEXT.length, mtime: "2026-11-16T00:00:00Z" },
        ],
      });
    }
    if (path === `${base}/content` && method === "GET") {
      return new Response(TEXT, { headers: { "content-type": "text/plain", etag: 'W/"1"' } });
    }
    return apiError(404, "not_found");
  });
}

const panel = () =>
  h(
    AuthProvider,
    null,
    h(
      SignedIn,
      null,
      h(WorkspaceBrowser, { scope: { kind: "session", sessionId: SESSION }, active: true }),
    ),
  );

const image = () => document.querySelector("[data-slot=document-reader-content] img");
const editButtons = () =>
  [...document.querySelectorAll("button")].filter(
    (b) => b.getAttribute("aria-label") === S.common.edit,
  );
const editor = () => document.querySelector("textarea");

async function openMarkdown(): Promise<void> {
  disk();
  await mount(panel());
  await waitFor(() => document.querySelector(`[data-tree-path="${FILE}"]`) !== null);
  await click(document.querySelector(`[data-tree-path="${FILE}"]`)!);
  await waitFor(() => image() !== null);
}
const link = () => document.querySelector("[data-slot=document-reader-content] a");

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("a rendered Markdown file in the Files panel", () => {
  it("keeps its image and its link in place when the panel renders again", async () => {
    disk();
    const page = await mount(panel());
    await waitFor(() => document.querySelector(`[data-tree-path="${FILE}"]`) !== null);
    await click(document.querySelector(`[data-tree-path="${FILE}"]`)!);
    await waitFor(() => image() !== null);
    const before = { image: image(), link: link() };

    await page.rerender(panel());

    expect(image()).toBe(before.image);
    expect(link()).toBe(before.link);
  });
});

/** The view switch's choice named `label` (the kit's segmented control: a radio). */
function viewChoice(label: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(
    (r) => r.textContent?.trim() === label,
  );
  if (found === undefined) throw new Error(`no view choice named ${JSON.stringify(label)}`);
  return found;
}

describe("Edit on a Markdown file", () => {
  it("is one button that keeps its place whether the file reads rendered or as source", async () => {
    await openMarkdown();
    const rendered = editButtons();
    expect(rendered).toHaveLength(1);

    await click(viewChoice(S.files.htmlSource));
    await waitFor(() => image() === null);

    expect(editButtons()).toHaveLength(1);
    expect(editButtons()[0]).toBe(rendered[0]);
  });

  it("opens the source editor from the rendered view and from the source view alike", async () => {
    await openMarkdown();
    await click(button(S.common.edit));
    await waitFor(() => editor() !== null);
    expect(editor()!.value).toBe(TEXT);

    await click(button(S.files.discardChanges));
    await waitFor(() => editor() === null);
    await click(viewChoice(S.files.htmlSource));
    await click(button(S.common.edit));
    await waitFor(() => editor() !== null);
    expect(editor()!.value).toBe(TEXT);
  });
});
