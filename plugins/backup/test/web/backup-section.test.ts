// @vitest-environment jsdom
/**
 * «Back up» on Settings › Server › Backup & move in a browser (backup-section.tsx and
 * backup-downloads.ts), through the app's real downloader against the fetch fake. The browser
 * here has no save dialog, so the bytes are gathered and saved by the app at the end.
 *
 * - Given Back up clicked while the server is still writing the backup, the row says it is
 *   packing and its Back up cannot be pressed — also after Settings is closed and opened again —
 *   and the download is listed in the app's download list. Once the last byte is in and the file
 *   saved, the row names the file the server named and its size, with nothing to show in a
 *   folder (a browser has none to show).
 * - Given the server refuses the backup, the row says it failed and why, with Retry; Retry asks
 *   again and, answered, the row names the file.
 */
// The face's host first: the page downloads through the app's own downloader.
import "@prismshadow/penguin-web/test/plugin-host";
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSection } from "../../src/web/backup-section";
import { backupDownloads } from "../../src/web/backup-downloads";
import { S } from "../../src/web/strings";
import { LocaleProvider, downloadsStore, formatBytes } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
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
  backupDownloads.setState({}, true);
});

async function open() {
  const { container } = await mount(
    h(LocaleProvider, null, h(BackupSection, { openPage: () => undefined, openSubPage: () => undefined, kept: new Map(), foot: () => null })),
  );
  return container;
}

const row = (scope: string) => document.querySelector<HTMLElement>(`[data-backup-row="${scope}"]`)!;
const line = (scope: string) => row(scope).querySelector('[role="status"]')?.textContent ?? null;
const backUpButton = (scope: string) =>
  [...row(scope).querySelectorAll("button")].find((b) => b.textContent === S.backup.backUp)!;

describe("Back up on the Backup & move page, in a browser", () => {
  it("says the row is packing until the file is saved, then names the file and its size", async () => {
    const backup = streamedBackup();
    stubFetch((request) =>
      request.path === "/api/admin/backup/all" ? backup.response() : apiError(404, "not_found"),
    );
    await open();
    expect(line("all")).toBeNull();

    await click(backUpButton("all"));
    await waitFor(() => line("all") === S.backup.backupLine.packing(null));
    expect(backUpButton("all").disabled).toBe(true);
    expect(downloadsStore.getState().items.map((item) => item.state)).toEqual(["running"]);
    expect(saved).toEqual([]);

    // Settings closed and opened again while the server still writes.
    await unmountAll();
    await open();
    expect(line("all")).toBe(S.backup.backupLine.packing(null));
    expect(backUpButton("all").disabled).toBe(true);

    backup.write(3000);
    backup.end();
    await waitFor(() => saved.length === 1);
    await waitFor(() => line("all") === S.backup.backupLine.done(NAME, formatBytes(3000)));
    expect(saved).toEqual([NAME]);
    expect(backUpButton("all").disabled).toBe(false);
    expect(row("all").textContent).not.toContain(S.backup.backupLine.showInFolder);
    // The other rows started nothing.
    expect(line("projects")).toBeNull();
  });

  it("says why a refused backup failed, and Retry asks again", async () => {
    const backup = streamedBackup();
    const fetch = stubFetch(() => apiError(500, "backup_failed", "The traces could not be read."));
    await open();

    await click(backUpButton("traces"));
    await waitFor(() => row("traces").querySelector('[role="status"] button') !== null);
    expect(line("traces")).toContain(S.backup.backupLine.failed(""));
    expect(line("traces")).toContain("The traces could not be read.");
    expect(backUpButton("traces").disabled).toBe(false);
    expect(saved).toEqual([]);

    fetch.answer(() => backup.response());
    await click(button(S.backup.backupLine.retry));
    backup.write(10);
    backup.end();
    await waitFor(() => line("traces") === S.backup.backupLine.done(NAME, formatBytes(10)));
    expect(fetch.requests.map((r) => r.path)).toEqual([
      "/api/admin/backup/traces",
      "/api/admin/backup/traces",
    ]);
    expect(saved).toEqual([NAME]);
  });
});
