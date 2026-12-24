// @vitest-environment jsdom
/**
 * The restore dialog's plan (plugins/backup/src/web/restore-dialog.tsx), drawn over a store that
 * holds one, while parts are ticked and unticked:
 *
 * - Replace shows in the button's words and colour only where something will be replaced.
 * - A tick moves nothing: the choice and both buttons stay, off while there is nothing for them.
 * - Until the new plan is there the lines say what the last one said, never a made-up zero.
 */
import "@prismshadow/penguin-web/test/plugin-host";
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { LocaleProvider } from "@prismshadow/penguin-web/internal";
import { dialogs, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import type { ScannedBackup } from "../../src/restore-driver";
import type { BackupPart, RestorePlan } from "../../src/types";
import { createBackupPageStore, type RestoreRun } from "../../src/web/backup-state";
import { RestoreDialog } from "../../src/web/restore-dialog";
import { S } from "../../src/web/strings";

const backup = (parts: BackupPart[]) =>
  ({
    manifest: {
      createdAt: "2026-12-01T00:00:00.000Z",
      app: { version: "0.2.13" },
      source: { os: "darwin" },
    },
    summary: { leftOut: [] },
    parts,
    request: {
      projects: [{ id: "alpha", name: "Alpha" }],
      traces: [{ projectId: "alpha", agentId: "a", sessions: ["1", "2", "3"] }],
    },
  }) as unknown as ScannedBackup;

const ALPHA = { projects: [{ id: "alpha", name: "Alpha", action: "replace" }] };
const CHATS = { traces: [{ projectId: "alpha", agentId: "a", action: "add", present: [] }] };
const plan = (...of: object[]) => Object.assign({}, ...of) as RestorePlan;

const whole = backup(["projects", "traces"]);
const chats = backup(["traces"]);

const store = createBackupPageStore();
async function show(run: Partial<RestoreRun>) {
  const all = plan(ALPHA, CHATS);
  const base: RestoreRun = {
    fileName: "b.tar.gz",
    phase: "plan",
    replace: false,
    whole,
    wholePlan: all,
    scanned: whole,
    planned: whole,
    plan: all,
  };
  await act(async () => store.setState({ run: { ...base, ...run } }));
}
const d = () => S.backup.dialog;
const text = () => dialogs().at(-1)!.textContent ?? "";
const buttons = () => [
  ...dialogs().at(-1)!.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-footer"] button'),
];
const radios = () => [...dialogs().at(-1)!.querySelectorAll('[role="radio"]')];

afterEach(unmountAll);

describe("the restore dialog", () => {
  it("speaks of replacing only where something will be replaced", async () => {
    await mount(h(LocaleProvider, null, h(RestoreDialog, { store })));
    await show({ replace: true });
    expect(buttons().map((b) => b.textContent)).toEqual([d().cancel, d().confirmReplace]);
    // Only the conversations are left ticked.
    await show({ replace: true, scanned: chats, planned: chats, plan: plan(CHATS) });
    expect(buttons().map((b) => b.textContent)).toEqual([d().cancel, d().confirm]);
    expect(buttons()[1]!.disabled).toBe(false);
    expect(radios()).toHaveLength(2);
    expect(radios().every((r) => r.hasAttribute("data-disabled"))).toBe(true);
  });

  it("keeps its buttons and says so when nothing is ticked", async () => {
    await mount(h(LocaleProvider, null, h(RestoreDialog, { store })));
    const none = backup([]);
    await show({ scanned: none, planned: none, plan: {} });
    expect(buttons().map((b) => b.textContent)).toEqual([d().cancel, d().confirm]);
    expect(buttons()[1]!.disabled).toBe(true);
    expect(text()).toContain(d().nothingChosen);
  });

  it("says no number for a part that is not planned yet", async () => {
    await mount(h(LocaleProvider, null, h(RestoreDialog, { store })));
    const { parts } = S.backup;
    // The Projects are ticked again; their plan is on its way.
    await show({ planned: chats, plan: plan(CHATS), planning: true });
    expect(text()).toContain(d().leftAlone(parts.projects));
    expect(text()).not.toContain(d().planLine(parts.projects, 0, 0, 0));
    expect(text()).toContain(d().planLine(parts.traces, 3, 0, 0));
    expect(buttons()[1]!.disabled).toBe(true);
    await show({});
    expect(text()).toContain(d().planLine(parts.projects, 0, 1, 0));
  });
});
