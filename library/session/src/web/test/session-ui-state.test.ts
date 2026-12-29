/**
 * What a person changed in a conversation's page, kept while the page is not there: by workspace
 * scope and Session, for a few of each. A message box's files are let go of with it.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttachmentTray } from "@prismshadow/penguin-web/internal";
import {
  clearComposerUiSnapshot,
  deleteSessionUiSnapshotEverywhere,
  ensureSessionUiSnapshot,
  moveSessionUiSnapshot,
  readSessionUiSnapshot,
  resetAllSessionUiSnapshots,
} from "@prismshadow/penguin-library-session/web/chat/session-ui-state";

const SCOPE = "acct-1:proj-1";

afterEach(resetAllSessionUiSnapshots);

describe("session-ui-state store lifecycle", () => {
  it("isolates scopes, moves snapshots on healed session id, and disposes trays on delete/evict", () => {
    const trayA = new AttachmentTray();
    const disposeA = vi.spyOn(trayA, "dispose");
    const snapA = ensureSessionUiSnapshot(SCOPE, "s-a")!;
    snapA.composer = { text: "hello", tray: trayA };
    snapA.panels = {
      fileOpenRequest: { path: "README.md" },
      memoryRequest: { target: null },
      subagentFocus: { sessionId: "child-1", origin: ["child-1"] },
      subagentTaskScope: { anchorSessionId: "child-1" },
    };

    // Moving to a healed session id carries all state without disposing the tray.
    moveSessionUiSnapshot(SCOPE, "s-a", "s-a-healed");
    expect(readSessionUiSnapshot(SCOPE, "s-a")).toBeNull();
    const moved = readSessionUiSnapshot(SCOPE, "s-a-healed")!;
    expect(moved.composer.text).toBe("hello");
    expect(moved.composer.tray).toBe(trayA);
    expect(moved.panels.fileOpenRequest).toEqual({ path: "README.md" });
    expect(disposeA).not.toHaveBeenCalled();

    // Another scope cannot see it.
    expect(readSessionUiSnapshot("acct-2:proj-1", "s-a-healed")).toBeNull();

    // Clearing composer removes composer draft without touching panels.
    clearComposerUiSnapshot(SCOPE, "s-a-healed");
    expect(readSessionUiSnapshot(SCOPE, "s-a-healed")!.composer).toEqual({});
    expect(readSessionUiSnapshot(SCOPE, "s-a-healed")!.panels.fileOpenRequest).toEqual({
      path: "README.md",
    });

    // Deleting disposes any stashed tray.
    const trayB = new AttachmentTray();
    const disposeB = vi.spyOn(trayB, "dispose");
    ensureSessionUiSnapshot(SCOPE, "s-b")!.composer.tray = trayB;
    deleteSessionUiSnapshotEverywhere("s-b");
    expect(disposeB).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot(SCOPE, "s-b")).toBeNull();

    // deleteSessionUiSnapshotEverywhere removes across all scopes.
    const trayC = new AttachmentTray();
    const disposeC = vi.spyOn(trayC, "dispose");
    ensureSessionUiSnapshot("acct-2:proj-1", "s-c")!.composer.tray = trayC;
    deleteSessionUiSnapshotEverywhere("s-c");
    expect(disposeC).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot("acct-2:proj-1", "s-c")).toBeNull();

    // Evicting the oldest scope (cap = 2) disposes its trays.
    const trayOld = new AttachmentTray();
    const disposeOld = vi.spyOn(trayOld, "dispose");
    ensureSessionUiSnapshot("scope-1", "s-1")!.composer.tray = trayOld;
    ensureSessionUiSnapshot("scope-2", "s-2");
    ensureSessionUiSnapshot("scope-3", "s-3");
    expect(disposeOld).toHaveBeenCalledTimes(1);
    expect(readSessionUiSnapshot("scope-1", "s-1")).toBeNull();
  });
});
