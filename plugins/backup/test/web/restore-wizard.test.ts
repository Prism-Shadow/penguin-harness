// @vitest-environment jsdom
/**
 * Restore from a backup in the desktop app (plugins/backup/src/web/restore-wizard.tsx), against a
 * fake of the restore steps' bridge (restore-bridge.ts, over the shell's shell-step bridge).
 *
 * - Given a chosen backup with secrets and a Workspace from another path, the steps go summary →
 *   passphrase → paths → confirmation; Next waits on the passphrase page until a passphrase is
 *   typed; the confirmation says where the data here is kept; Start hands the shell the
 *   passphrase and the place, and the run's steps follow the shell's updates.
 * - Given the shell answering a wrong passphrase, the steps come back to the passphrase page and
 *   say so.
 * - Given a file the app cannot restore because a newer version made it, the dialog says so and
 *   offers to check for updates; nothing starts.
 * - Given Cancel before the confirmation, the shell is told to forget the chosen file.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import type { RestorePlanView } from "../../src/types";
import type {
  RestoreBridge,
  RestoreChoice,
  RestoreRunState,
  RestoreStartRequest,
} from "../../src/web/restore-bridge";
import { RestoreWizard } from "../../src/web/restore-wizard";
import { S } from "../../src/web/strings";
import {
  button,
  click,
  dialogs,
  field,
  hasButton,
  mount,
  type,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const ASIDE = "/home/ana/.penguin/data.before-restore-20261214-083012";
const PLAN: RestorePlanView = {
  createdAt: "2026-12-12T09:30:00.000Z",
  source: { os: "darwin", arch: "arm64", root: "/Users/ana/.penguin/data", home: "/Users/ana" },
  version: "1.3.0",
  appVersion: "1.3.0",
  versionDiffers: false,
  counts: { projects: 2, agents: 3, sessions: 40 },
  bytes: 1000,
  secrets: true,
  existing: "in_use",
  aside: ASIDE,
  root: "/home/ana/.penguin/data",
  workspaces: [{ from: "/Users/ana/code/site", suggested: "/home/ana/code/site", packed: false }],
};

interface FakeBridge extends RestoreBridge {
  starts: RestoreStartRequest[];
  resets: number;
  push(state: RestoreRunState): Promise<void>;
}

function fakeBridge(choice: RestoreChoice): FakeBridge {
  const listeners = new Set<(s: RestoreRunState) => void>();
  const bridge: FakeBridge = {
    starts: [],
    resets: 0,
    chooseBackup: async () => choice,
    chooseFolder: async () => null,
    start: (req) => {
      bridge.starts.push(req);
    },
    state: async () => ({ phase: "idle" }),
    reset: () => {
      bridge.resets += 1;
    },
    onUpdate: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push: async (state) => {
      await act(async () => {
        for (const l of listeners) l(state);
      });
    },
  };
  return bridge;
}

async function open(bridge: RestoreBridge) {
  const closed: string[] = [];
  await mount(
    h(LocaleProvider, null, h(RestoreWizard, { bridge, onClose: () => closed.push("close") })),
  );
  await click(button(S.backup.wizard.choose));
  return closed;
}

const text = () => dialogs()[0]?.textContent ?? "";

afterEach(unmountAll);

describe("restoring from a backup in the desktop app", () => {
  it("walks the summary, passphrase, paths and confirmation, then follows the run", async () => {
    stubFetch();
    const bridge = fakeBridge({ ok: true, file: "b.tar.gz", plan: PLAN });
    await open(bridge);
    await waitFor(() => text().includes(S.backup.wizard.secretsCarried));
    await click(button(S.backup.next));
    expect(button(S.backup.next).disabled).toBe(true);
    await type(field(S.backup.wizard.passphraseTitle), "correct horse");
    await click(button(S.backup.next));
    expect((field("/Users/ana/code/site") as HTMLInputElement).value).toBe("/home/ana/code/site");
    await click(button(S.backup.next));
    expect(text()).toContain(ASIDE);
    await click(button(S.backup.wizard.start));
    expect(bridge.starts).toEqual([
      { passphrase: "correct horse", map: { "/Users/ana/code/site": "/home/ana/code/site" } },
    ]);
    await bridge.push({ phase: "restoring", step: "unpack", bytesRead: 10, totalBytes: 100 });
    const unpack = document.querySelector('[data-step="unpack"]');
    expect(unpack?.textContent).toContain(S.backup.wizard.steps.unpack);
    expect(hasButton(S.backup.cancel)).toBe(false);
  });

  it("comes back to the passphrase when the shell says it is wrong", async () => {
    stubFetch();
    const bridge = fakeBridge({
      ok: true,
      file: "b.tar.gz",
      plan: { ...PLAN, workspaces: [] },
    });
    await open(bridge);
    await waitFor(() => hasButton(S.backup.next));
    await click(button(S.backup.next));
    await type(field(S.backup.wizard.passphraseTitle), "wrong");
    await click(button(S.backup.next));
    await click(button(S.backup.wizard.start));
    await bridge.push({ phase: "stopping" });
    await bridge.push({
      phase: "failed",
      error: { code: "wrong_passphrase", message: "The passphrase is wrong." },
    });
    await waitFor(() => text().includes(S.backup.wizard.errors.wrong_passphrase!));
    expect(field(S.backup.wizard.passphraseTitle)).toBeDefined();
  });

  it("says a newer version made the backup and offers to check for updates", async () => {
    stubFetch();
    const bridge = fakeBridge({
      ok: false,
      file: "new.tar.gz",
      error: { code: "format_too_new", message: "Made by 9.0.0." },
    });
    await open(bridge);
    await waitFor(() => hasButton(S.backup.wizard.checkUpdates));
    expect(text()).toContain(S.backup.wizard.errors.format_too_new!);
    expect(bridge.starts).toEqual([]);
  });

  it("forgets the chosen file when cancelled before the confirmation", async () => {
    stubFetch();
    const bridge = fakeBridge({ ok: true, file: "b.tar.gz", plan: PLAN });
    const closed = await open(bridge);
    await waitFor(() => hasButton(S.backup.next));
    await click(button(S.backup.cancel));
    expect(bridge.resets).toBe(1);
    expect(closed).toEqual(["close"]);
    expect(bridge.starts).toEqual([]);
  });
});
