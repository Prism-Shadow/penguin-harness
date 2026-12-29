// @vitest-environment jsdom
/**
 * The backup on Settings › Storage & backup in a browser (backup-section.tsx and
 * backup-downloads.ts), through the app's real downloader against the fetch fake. The browser
 * here has no save dialog, so the bytes are gathered and saved by the app at the end.
 *
 * - Every part is ticked to begin with and the button backs up everything; with some of them it says
 *   how many and asks the server for those, with none it waits. The choice is there on coming back.
 * - Given a backup the server is still writing, the card says it is packing and the button cannot be
 *   pressed, also after Settings is closed and opened again, and the download is listed in the app's
 *   download list. Once the last byte is in and the file saved, the card names the file the server
 *   named and its size, with nothing to show in a folder (a browser has none to show).
 * - Given the server refuses the backup, the card says it failed and why, with Retry; Retry asks
 *   again and, answered, the card names the file.
 * - Given a file that is no backup, by its ending or by what it holds, the restore's dialog says so
 *   and nothing is sent.
 */
// The face's host first: the page downloads through the app's own downloader.
import "@prismshadow/penguin-web/test/plugin-host";
import { File } from "node:buffer";
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSection } from "../../src/web/backup-section";
import { backupDownload } from "../../src/web/backup-downloads";
import { S } from "../../src/web/strings";
import type { BackupPart } from "../../src/types";
import { LocaleProvider, downloadsStore, formatBytes } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  pickFile,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const NAME = "PenguinHarness-backup-2026-12-16-0930.tar.gz";

/** A backup the test writes into the response as it goes. */
function streamedBackup() {
  let out!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      out = controller;
    },
  });
  return {
    response: () =>
      new Response(body, {
        headers: {
          "content-type": "application/gzip",
          "content-disposition": `attachment; filename="${NAME}"`,
        },
      }),
    write: (bytes: number) => out.enqueue(new Uint8Array(bytes)),
    end: () => out.close(),
  };
}

/** The files the app saved, by name. */
let saved: string[];

beforeEach(() => {
  saved = [];
  URL.createObjectURL = () => "blob:backup";
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    if (this.href.startsWith("blob:")) saved.push(this.download);
  });
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  downloadsStore.setState({ items: [], visible: false, latest: null });
  backupDownload.setState({ id: null });
  kept = new Map();
});

/** What Settings keeps for the page while the reader is elsewhere. */
let kept = new Map<string, unknown>();

async function open() {
  const { container } = await mount(
    h(LocaleProvider, null, h(BackupSection, { openPage: () => undefined, kept })),
  );
  return container;
}

const line = () => document.querySelector('[role="status"]')?.textContent ?? null;
/** The button that backs up, whatever it says now. */
const backUpButton = () =>
  [...document.querySelectorAll("button")].find((b) =>
    [S.backup.backUpAll, ...[0, 1, 2, 3].map((n) => S.backup.backUpSome(n))].includes(said(b)),
  )!;
/** A button's words, without the unseen ones that keep its width. */
const said = (b: Element) =>
  [...b.querySelectorAll("span > span:not([aria-hidden])")].map((x) => x.textContent).join("");
const tile = (part: BackupPart) =>
  document.querySelector<HTMLElement>(`[data-settings-anchor="backup-${part}"] [role="checkbox"]`)!;

describe("the backup in a browser", () => {
  it("backs up everything unless a part is left out, and waits when all are", async () => {
    const backup = streamedBackup();
    const fetch = stubFetch(() => backup.response());
    await open();
    expect(said(backUpButton())).toBe(S.backup.backUpAll);
    await click(tile("plugins"));
    await click(tile("agent-state"));
    expect(said(backUpButton())).toBe(S.backup.backUpSome(2));

    // The choice is kept for the reader who comes back.
    await unmountAll();
    await open();
    expect(said(backUpButton())).toBe(S.backup.backUpSome(2));
    await click(tile("projects"));
    await click(tile("traces"));
    expect(backUpButton().hasAttribute("disabled")).toBe(true);
    await click(tile("traces"));
    await click(tile("projects"));
    await click(backUpButton());
    await waitFor(() => fetch.requests.length === 1);
    expect(fetch.requests[0]!.path).toBe("/api/admin/backup/projects,traces");
    backup.end();
    await waitFor(() => saved.length === 1);
  });

  it("says it is packing until the file is saved, then names the file and its size", async () => {
    const backup = streamedBackup();
    stubFetch((request) =>
      request.path === "/api/admin/backup/all" ? backup.response() : apiError(404, "not_found"),
    );
    await open();
    expect(line()).toBeNull();

    await click(backUpButton());
    await waitFor(() => line() === S.backup.backupLine.packing(null));
    expect((backUpButton() as HTMLButtonElement).disabled).toBe(true);
    expect(downloadsStore.getState().items.map((item) => item.state)).toEqual(["running"]);
    expect(saved).toEqual([]);

    // Settings closed and opened again while the server still writes.
    await unmountAll();
    await open();
    expect(line()).toBe(S.backup.backupLine.packing(null));
    expect((backUpButton() as HTMLButtonElement).disabled).toBe(true);

    backup.write(3000);
    backup.end();
    await waitFor(() => saved.length === 1);
    await waitFor(() => line() === S.backup.backupLine.done(NAME, formatBytes(3000)));
    expect(saved).toEqual([NAME]);
    expect((backUpButton() as HTMLButtonElement).disabled).toBe(false);
    expect(document.body.textContent).not.toContain(S.backup.backupLine.showInFolder);
  });

  it("says why a refused backup failed, and Retry asks again", async () => {
    const backup = streamedBackup();
    const fetch = stubFetch(() => apiError(500, "backup_failed", "The traces could not be read."));
    await open();

    await click(backUpButton());
    await waitFor(() => document.querySelector('[role="status"] button') !== null);
    expect(line()).toContain(S.backup.backupLine.failed(""));
    expect(line()).toContain("The traces could not be read.");
    expect((backUpButton() as HTMLButtonElement).disabled).toBe(false);
    expect(saved).toEqual([]);

    fetch.answer(() => backup.response());
    await click(button(S.backup.backupLine.retry));
    backup.write(10);
    backup.end();
    await waitFor(() => line() === S.backup.backupLine.done(NAME, formatBytes(10)));
    expect(fetch.requests.map((r) => r.path)).toEqual([
      "/api/admin/backup/all",
      "/api/admin/backup/all",
    ]);
    expect(saved).toEqual([NAME]);
  });

  it.each(["holiday.png", "archive.tar.gz"])("says that %s is not a backup", async (name) => {
    const server = stubFetch(() => apiError(500, "internal"));
    await open();
    const picked = new File(["not a backup"], name) as unknown as globalThis.File;
    await pickFile(document.querySelector<HTMLInputElement>('input[type="file"]')!, picked);
    await waitFor(
      () =>
        document
          .querySelector('[role="dialog"]')
          ?.textContent?.includes(S.backup.dialog.problem.not_a_backup) === true,
    );
    expect(server.requests).toEqual([]);
  });
});
