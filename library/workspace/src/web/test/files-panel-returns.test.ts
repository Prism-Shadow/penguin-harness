// @vitest-environment jsdom
/**
 * The open file as the Files panel comes back on screen: a text file shows what is on disk by then,
 * and says when it is gone. In the editor, text that is not saved stays, and the editor says that
 * the file changed.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AuthProvider, S } from "@prismshadow/penguin-web/internal";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  button,
  click,
  mount,
  settle,
  type,
  unmountAll,
  waitFor,
  type Mounted,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

/** The panel keeps unsaved text per Session for the life of the page: each test has its own. */
let session = "";
let opened = 0;
let disk: Map<string, { text: string; version: number }>;
let panel: Mounted;

const write = (name: string, text: string) =>
  disk.set(name, { text, version: (disk.get(name)?.version ?? 0) + 1 });

beforeEach(() => {
  session = `session-returns-${(opened += 1)}`;
  disk = new Map();
  write("notes.txt", "at first\n");
  stubFetch(({ method, path, query }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    const base = `/api/sessions/${session}/files`;
    if (path === base)
      return json({
        path: query.get("path") ?? "",
        entries: [...disk.keys()].map((name) => ({
          name,
          kind: "file",
          sizeBytes: 9,
          mtime: "2026-12-24T00:00:00Z",
        })),
      });
    if (path !== `${base}/content` || method !== "GET") return apiError(404, "not_found");
    const name = query.get("path") ?? "";
    const file = disk.get(name);
    if (!file) return apiError(404, "path_not_found");
    return new Response(file.text, {
      headers: { "content-type": "text/plain", etag: `W/"${file.version}"` },
    });
  });
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const element = (active: boolean) =>
  h(
    AuthProvider,
    null,
    h(
      SignedIn,
      null,
      h(WorkspaceBrowser, { scope: { kind: "session", sessionId: session }, active }),
    ),
  );
const row = (name: string) => document.querySelector(`[data-tree-path="${name}"]`);
const shown = () =>
  [...document.querySelectorAll('[data-slot="source-code"] .line')]
    .map((line) => line.textContent)
    .join("\n");
const editor = () =>
  document.querySelector<HTMLTextAreaElement>(
    `textarea[aria-label="${S.files.editorLabel("notes.txt")}"]`,
  );

async function open(name: string): Promise<void> {
  panel = await mount(element(true));
  await waitFor(() => row(name) !== null);
  await click(row(name)!);
  await waitFor(() => shown().includes("at first"));
  await settle();
}
/** The panel leaves the screen, `change` happens, and it is back. */
async function away(change: () => void): Promise<void> {
  await panel.rerender(element(false));
  change();
  await panel.rerender(element(true));
  await settle();
}

it("shows a text file as it is on disk, and says when it is gone", async () => {
  await open("notes.txt");
  await away(() => write("notes.txt", "the Agent's words\n"));
  await waitFor(() => shown().includes("the Agent's words"));
  expect(shown()).not.toContain("at first");

  const kept = disk.get("notes.txt")!;
  await away(() => disk.delete("notes.txt"));
  await waitFor(() => document.body.textContent!.includes(S.files.previewGone));
  await away(() => disk.set("notes.txt", kept));
  await waitFor(() => shown().includes("the Agent's words"));
  expect(document.body.textContent).not.toContain(S.files.previewGone);
});

it("keeps what is typed and not saved, and takes the new text where nothing is", async () => {
  await open("notes.txt");
  await click(button(S.common.edit));
  await waitFor(() => editor() !== null);
  await away(() => write("notes.txt", "the Agent's words\n"));
  await waitFor(() => editor()!.value === "the Agent's words\n");

  await type(editor()!, "my own words\n");
  await away(() => write("notes.txt", "the Agent's next words\n"));
  await waitFor(() => document.body.textContent!.includes(S.files.changedOnDisk));
  expect(editor()!.value).toBe("my own words\n");
  await away(() => disk.delete("notes.txt"));
  expect(editor()!.value).toBe("my own words\n");
});
