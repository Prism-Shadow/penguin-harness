/**
 * The backup dialog's choices (plugins/backup/src/web/backup-form.ts).
 *
 * - Given a measurement, the dialog opens on its proposed folder with no logs, no Workspace
 *   outside the data root and no secrets; the estimate then grows by the logs only once they are
 *   included, and by each outside Workspace only once it is ticked.
 * - Given two passphrases that differ, the backup cannot start; typed the same, it can, and the
 *   request carries the passphrase; with none, the request carries none.
 * - Given less free space at the proposed folder than the estimate, the backup cannot start; a
 *   folder typed elsewhere is not judged by the proposed one's free space.
 */
import { describe, expect, it } from "vitest";
import type { BackupMeasureResponse } from "../../src/types";
import {
  canStart,
  estimateBytes,
  initialForm,
  lacksSpace,
  passphraseMismatch,
  startRequest,
} from "../../src/web/backup-form";

const MEASURE: BackupMeasureResponse = {
  job: null,
  folder: "/home/ana/Documents",
  fresh: false,
  firstRunDismissed: false,
  parts: {
    traces: 600,
    agentState: 100,
    workspaces: 100,
    scratchpads: 50,
    appData: 50,
    plugins: 50,
    logs: 40,
    settings: 50,
  },
  counts: { projects: 1, agents: 2, sessions: 3 },
  outside: [
    { path: "/srv/site", bytes: 300 },
    { path: "/mnt/gone", bytes: null },
  ],
  secrets: {
    modelKeys: 1,
    modelSignIns: 0,
    vaults: 0,
    bots: 0,
    sshPasswords: 0,
    pluginSettings: 0,
  },
  freeBytes: 10_000,
};

describe("the backup dialog's choices", () => {
  it("opens with nothing optional chosen, and the estimate follows the logs and ticked Workspaces", () => {
    const form = initialForm(MEASURE);
    expect(form).toMatchObject({
      folder: "/home/ana/Documents",
      includeLogs: false,
      passphrase: "",
    });
    expect(form.workspaces.size).toBe(0);
    expect(estimateBytes(MEASURE, form)).toBe(1000);
    expect(estimateBytes(MEASURE, { ...form, includeLogs: true })).toBe(1040);
    expect(estimateBytes(MEASURE, { ...form, workspaces: new Set(["/srv/site"]) })).toBe(1300);
  });

  it("starts only with matching passphrases, and sends the passphrase only when one is typed", () => {
    const form = initialForm(MEASURE);
    const mismatched = { ...form, passphrase: "correct horse", again: "correct hors" };
    expect(passphraseMismatch(mismatched)).toBe(true);
    expect(canStart(MEASURE, mismatched)).toBe(false);
    const matched = { ...mismatched, again: "correct horse" };
    expect(canStart(MEASURE, matched)).toBe(true);
    expect(startRequest(matched)).toEqual({
      folder: "/home/ana/Documents",
      passphrase: "correct horse",
      includeWorkspaces: [],
      includeLogs: false,
    });
    expect(startRequest(form)).not.toHaveProperty("passphrase");
  });

  it("waits when the proposed folder lacks the room, but not for a folder typed elsewhere", () => {
    const tight = { ...MEASURE, freeBytes: 900 };
    const form = initialForm(tight);
    expect(lacksSpace(tight, form)).toBe(true);
    expect(canStart(tight, form)).toBe(false);
    expect(canStart(tight, { ...form, folder: "/mnt/big" })).toBe(true);
    expect(canStart(tight, { ...form, folder: "  " })).toBe(false);
  });
});
