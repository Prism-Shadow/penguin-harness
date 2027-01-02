// @vitest-environment jsdom
/**
 * «Back up» on Settings › Server › Backup & move in the desktop app's window, where the shell
 * downloads (window.penguinWindow.downloads, stood in for here as its preload hands it over).
 *
 * - Given Back up clicked, the shell is handed the part's URL on this page's origin, and the row
 *   says it is packing for as long as the shell reports the download moving — a click alone
 *   proves nothing. Once the shell reports the file complete, the row names it and its size,
 *   and Show in folder asks the shell to show that very download.
 * - Given the download removed from the download list, the row's line goes with it.
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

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
import {
  LocaleProvider,
  downloadsStore,
  formatBytes,
  rebindDownloadsForTest,
} from "@prismshadow/penguin-web/internal";
import {
  button,
  click,
  mount,
  run,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";

const NAME = "PenguinHarness-agent-state-2026-12-16-0930.tar.gz";

beforeEach(() => {
  rebindDownloadsForTest();
});

afterEach(async () => {
  await unmountAll();
  delete (window as unknown as { penguinWindow?: unknown }).penguinWindow;
  rebindDownloadsForTest();
});

const row = (scope: string) => document.querySelector<HTMLElement>(`[data-backup-row="${scope}"]`)!;
const line = (scope: string) => row(scope).querySelector('[role="status"]')?.textContent ?? null;
const backUpButton = (scope: string) =>
  [...row(scope).querySelectorAll("button")].find((b) => b.textContent === S.backup.backUp)!;

describe("Back up on the Backup & move page, in the desktop app", () => {
  it("follows the shell's download to the landed file, and shows it in its folder", async () => {
    await mount(h(LocaleProvider, null, h(BackupSection, { openPage: () => undefined })));

    await click(backUpButton("agent-state"));
    await waitFor(() => shell.starts.length === 1);
    const { id, url } = shell.starts[0]!;
    expect(new URL(url).pathname).toBe("/api/admin/backup/agent-state");
    expect(new URL(url).origin).toBe(location.origin);
    expect(line("agent-state")).toBe(S.backup.backupLine.packing(null));
    expect(backUpButton("agent-state").disabled).toBe(true);

    await run(() => shell.report({ id, url, name: NAME, state: "running", received: 0, total: 0 }));
    expect(line("agent-state")).toBe(S.backup.backupLine.packing(null));

    await run(() =>
      shell.report({ id, url, name: NAME, state: "done", received: 4096, total: 4096 }),
    );
    expect(line("agent-state")).toBe(
      `${S.backup.backupLine.done(NAME, formatBytes(4096))} ${S.backup.backupLine.showInFolder}`,
    );
    expect(backUpButton("agent-state").disabled).toBe(false);

    await click(button(S.backup.backupLine.showInFolder));
    expect(shell.acts).toEqual([{ id, action: "show" }]);

    await run(() =>
      downloadsStore.setState((s) => ({ items: s.items.filter((item) => item.id !== id) })),
    );
    expect(line("agent-state")).toBeNull();
  });
});
