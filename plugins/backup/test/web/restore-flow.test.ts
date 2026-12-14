/**
 * The restore steps' order and request (plugins/backup/src/web/restore-flow.ts).
 *
 * - Given a backup with secrets and Workspaces outside the data root, the steps are the summary,
 *   the passphrase, the paths and the confirmation; without either, the summary and the
 *   confirmation alone.
 * - Given the answers, the request carries the passphrase or "skip the secrets", and each
 *   Workspace's place as typed — an emptied one maps it nowhere.
 * - Given the shell's run steps, the step list marks the lines before the current one done, the
 *   current one under way (or failed), and the rest to come.
 */
import { describe, expect, it } from "vitest";
import type { RestorePlanView } from "../../src/web/restore-bridge";
import {
  initialAnswers,
  passphraseDone,
  restorePages,
  runLine,
  runLineStates,
  startRequestOf,
} from "../../src/web/restore-flow";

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
  aside: "/home/ana/.penguin/data.before-restore-20261214-083012",
  root: "/home/ana/.penguin/data",
  workspaces: [
    { from: "/Users/ana/code/site", suggested: "/home/ana/code/site", packed: false },
    { from: "/Users/ana/code/notes", suggested: "/home/ana/code/notes", packed: true },
  ],
};

describe("the restore steps", () => {
  it("ask for the passphrase and the paths only when the backup needs them", () => {
    expect(restorePages(PLAN)).toEqual(["summary", "passphrase", "mapping", "confirm"]);
    expect(restorePages({ ...PLAN, secrets: false, workspaces: [] })).toEqual([
      "summary",
      "confirm",
    ]);
  });

  it("hand the shell the passphrase or the skip, and each place with emptied ones mapped nowhere", () => {
    const answers = initialAnswers(PLAN);
    expect(passphraseDone(answers)).toBe(false);
    const typed = {
      ...answers,
      passphrase: "correct horse",
      places: { ...answers.places, "/Users/ana/code/notes": " " },
    };
    expect(passphraseDone(typed)).toBe(true);
    expect(startRequestOf(PLAN, typed)).toEqual({
      passphrase: "correct horse",
      map: { "/Users/ana/code/site": "/home/ana/code/site", "/Users/ana/code/notes": null },
    });
    expect(startRequestOf(PLAN, { ...typed, skipSecrets: true })).toMatchObject({
      skipSecrets: true,
    });
    expect(startRequestOf({ ...PLAN, secrets: false, workspaces: [] }, typed)).toEqual({});
  });

  it("mark the run's lines by where it stands", () => {
    const line = runLine({ phase: "restoring", step: "paths" });
    expect(line).toBe("rewrite");
    expect(runLineStates(line, false)).toEqual({
      stopping: "done",
      unpack: "done",
      rewrite: "current",
      replace: "pending",
      starting: "pending",
    });
    expect(runLineStates("unpack", true).unpack).toBe("failed");
    expect(runLine({ phase: "idle" })).toBeNull();
  });
});
