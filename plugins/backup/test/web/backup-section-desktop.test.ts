// @vitest-environment jsdom
/**
 * The backup on Settings › Storage & backup in the desktop app's window, where the shell
 * downloads (window.penguinWindow.downloads, stood in for here as its preload hands it over).
 *
 * - Given a backup started, the shell is handed its URL on this page's origin, and the card
 *   says it is packing for as long as the shell reports the download moving — a click alone
 *   proves nothing. Once the shell reports the file complete, the card names it and its size,
 *   and Show in folder asks the shell to show that very download.
 * - Given the download removed from the download list, the card's line goes with it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

/** The shell's side: what the page handed over, and the reports the test sends back. */
const shell = vi.hoisted(() => {
  type Report = {
    id: string;
    url: string;
    name: string;
    state: "running" | "done" | "cancelled" | "failed";
    received: number;
    total: number;
  };
  const listeners: Array<(download: Report) => void> = [];
  const state = {
    starts: [] as Array<{ id: string; url: string }>,
    acts: [] as Array<{ id: string; action: string }>,
    report: (download: Report) => listeners.forEach((listener) => listener(download)),
  };
  (window as unknown as { penguinWindow: unknown }).penguinWindow = {
    downloads: {
      list: async () => [],
      onUpdate: (listener: (download: Report) => void) => {
        listeners.push(listener);
        return () => undefined;
      },
      start: (id: string, url: string) => state.starts.push({ id, url }),
      act: (id: string, action: string) => state.acts.push({ id, action }),
    },
  };
  return state;
});

// The face's host next: the page downloads through the app's own downloader, here the shell's.
import "@prismshadow/penguin-web/test/plugin-host";
import { createElement as h } from "react";
import { BackupSection } from "../../src/web/backup-section";
import { S } from "../../src/web/strings";
import { LocaleProvider, downloadsStore, formatBytes } from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  run,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const NAME = "PenguinHarness-backup-2026-12-16-0930.tar.gz";

afterEach(unmountAll);

const line = () => document.querySelector('[role="status"]')?.textContent ?? null;
const backUpButton = () =>
  [...document.querySelectorAll("button")].find((b) => b.querySelector("span[aria-hidden]"))!;

describe("the backup in the desktop app", () => {
  it("follows the shell's download to the landed file, and shows it in its folder", async () => {
    await mount(
      h(LocaleProvider, null, h(BackupSection, { openPage: () => undefined, kept: new Map() })),
    );

    await click(backUpButton());
    await waitFor(() => shell.starts.length === 1);
    const { id, url } = shell.starts[0]!;
    expect(new URL(url).pathname).toBe("/api/admin/backup/all");
    expect(new URL(url).origin).toBe(location.origin);
    expect(line()).toBe(S.backup.backupLine.packing(null));
    expect(backUpButton().disabled).toBe(true);

    await run(() => shell.report({ id, url, name: NAME, state: "running", received: 0, total: 0 }));
    expect(line()).toBe(S.backup.backupLine.packing(null));

    await run(() =>
      shell.report({ id, url, name: NAME, state: "done", received: 4096, total: 4096 }),
    );
    expect(line()).toBe(
      `${S.backup.backupLine.done(NAME, formatBytes(4096))} ${S.backup.backupLine.showInFolder}`,
    );
    expect(backUpButton().disabled).toBe(false);

    await click(button(S.backup.backupLine.showInFolder));
    expect(shell.acts).toEqual([{ id, action: "show" }]);

    await run(() =>
      downloadsStore.setState((s) => ({ items: s.items.filter((item) => item.id !== id) })),
    );
    expect(line()).toBeNull();
  });
});
