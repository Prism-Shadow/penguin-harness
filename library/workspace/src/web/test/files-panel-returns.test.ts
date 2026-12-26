// @vitest-environment jsdom
/**
 * The open file as the Files panel comes back on screen (library/workspace's workspace-browser.tsx),
 * against a Session's Workspace behind the package's fetch fake.
 *
 * - Given a text file rewritten while the panel was off screen, when it is back, it shows the text
 *   on disk. Deleted meanwhile, it says so; there again the next time, it shows it.
 * - Given a file that did not change, nothing of it is drawn again: a video goes on in its player.
 *   Rewritten, the video is loaded again.
 * - Given the file open in the editor with text that is not saved, that text stays and the editor
 *   says that the file changed. With nothing typed, the editor takes the text on disk.
 * - Given a text file emptied meanwhile, it is empty.
 * - Given a text file that did not change, its content is not read again.
 * - Given another file chosen while the open one is read again, or right before the panel leaves,
 *   the chosen one is shown.
 * - Given a late answer about the video shown before, a change of the one on screen is still seen.
 * - Given a file nothing previews that was gone and is there again, it says that it can't be shown.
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
let held: { name: string; until: Promise<void> } | null;
/** The files whose whole content was asked for. */
let read: string[];
let panel: Mounted;

const write = (name: string, text: string) =>
  disk.set(name, { text, version: (disk.get(name)?.version ?? 0) + 1 });

beforeEach(() => {
  session = `session-returns-${(opened += 1)}`;
  disk = new Map();
  held = null;
  read = [];
  for (const name of ["notes.txt", "other.txt", "teaser.mp4", "other.mp4"])
    write(name, `${name} at first\n`);
  write("data.bin", "\0\0\0");
  stubFetch(async ({ method, path, query }) => {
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
    if (query.get("download") === null) read.push(name);
    if (held?.name === name) await held.until;
    const file = disk.get(name);
    if (!file) return apiError(404, "path_not_found");
    // The first byte of an empty file, as the server refuses it.
    const empty = query.get("download") !== null && file.text === "";
    return new Response(file.text, {
      status: empty ? 416 : 200,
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
const player = () => document.querySelector("video");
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
  await waitFor(
    () =>
      player() !== null ||
      shown().includes("at first") ||
      document.body.textContent!.includes(S.files.previewUnsupported),
  );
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

it("leaves a video alone that did not change, and loads a new one", async () => {
  await open("teaser.mp4");
  const before = player();
  await away(() => {});
  expect(player()).toBe(before);
  await away(() => write("teaser.mp4", "another take"));
  await waitFor(() => player() !== before);
  // At an address of its own: the browser would play the old recording for the same one.
  expect(player()!.src).not.toBe(before!.src);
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

it("shows the file chosen while the open one is read again", async () => {
  await open("notes.txt");
  let go = () => {};
  held = { name: "notes.txt", until: new Promise((done) => (go = done)) };
  await away(() => write("notes.txt", "the Agent's words\n"));
  await click(row("other.txt")!);
  await waitFor(() => shown().includes("other.txt at first"));
  go();
  await settle();
  expect(shown()).toContain("other.txt at first");
});

it("shows a file emptied meanwhile as empty", async () => {
  await open("notes.txt");
  await away(() => write("notes.txt", ""));
  await waitFor(() => !shown().includes("at first"));
  expect(document.body.textContent).not.toContain(S.files.previewGone);
});

it("does not read a text file again that did not change", async () => {
  await open("notes.txt");
  read = [];
  await away(() => {});
  expect(read).toEqual([]);
});

it("opens the file chosen right before the panel left, whatever became of the one before", async () => {
  for (const change of [
    () => write("notes.txt", "the Agent's words\n"),
    () => disk.delete("notes.txt"),
  ]) {
    await unmountAll();
    write("notes.txt", "notes.txt at first\n");
    await open("notes.txt");
    let go = () => {};
    held = { name: "other.txt", until: new Promise((done) => (go = done)) };
    await click(row("other.txt")!);
    await away(change);
    go();
    await waitFor(() => shown().includes("other.txt at first"));
  }
});

it("sees a changed video also after a late answer about the one before", async () => {
  let go = () => {};
  held = { name: "teaser.mp4", until: new Promise((done) => (go = done)) };
  await open("teaser.mp4");
  await click(row("other.mp4")!);
  await waitFor(() => player()!.src.includes("other.mp4"));
  await settle();
  go();
  await settle();
  const before = player();
  await away(() => write("other.mp4", "another take"));
  await waitFor(() => player() !== before);
});

it("no longer says that a file is gone once it is there, also one it can't show", async () => {
  await open("data.bin");
  const kept = disk.get("data.bin")!;
  await away(() => disk.delete("data.bin"));
  await waitFor(() => document.body.textContent!.includes(S.files.previewGone));
  await away(() => disk.set("data.bin", kept));
  await waitFor(() => document.body.textContent!.includes(S.files.previewUnsupported));
});
