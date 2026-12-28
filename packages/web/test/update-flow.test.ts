/**
 * update-flow.ts unit tests: the one state machine behind the App info dialog's update section
 * and the update button beside the account, fed by the two backends.
 *
 * The rules pinned here are the ones a user sees: nothing is fetched until they confirm (a
 * check ends in `available`, never `downloading`), a download that outlives the dialog still
 * reports through the update button, an installed release waits for an explicit restart — and
 * where the process cannot be restarted from the page, the dialog says so instead of pretending. A
 * restart the shell was asked for and did not make ends the wait: the restart step comes back
 * as the user's. The update button shows only while there is something to do or something
 * moving.
 *
 * Which backend: the desktop shell's own window updates through the shell, whatever started the
 * server; every other session through the server's release path.
 */
import { describe, expect, it } from "vitest";
import type {
  DesktopUpdateStatus,
  UpdateCheckResponse,
  UpdateJobStatus,
} from "@prismshadow/penguin-server/api";
import {
  NO_LOCAL,
  clientFlow,
  releaseFlow,
  releaseUrlFor,
  updateButtonBusy,
  updateButtonModel,
  updateModeFor,
  type FlowLocal,
  type UpdateFlow,
} from "../src/lib/update-flow";

const check = (over: Partial<UpdateCheckResponse> = {}): UpdateCheckResponse => ({
  currentVersion: "0.2.9",
  buildDate: "2026-08-28",
  latestVersion: "0.3.0",
  updateAvailable: true,
  releaseUrl: "https://github.com/Prism-Shadow/penguin-harness/releases/tag/v0.3.0",
  publishedAt: null,
  checkedAt: "2026-08-28T00:00:00.000Z",
  ...over,
});

const job = (over: Partial<UpdateJobStatus> = {}): UpdateJobStatus => ({
  state: "idle",
  targetVersion: "0.3.0",
  output: "",
  ...over,
});

const shell = (over: Partial<DesktopUpdateStatus> = {}): DesktopUpdateStatus => ({
  appVersion: "0.2.9",
  state: "idle",
  ...over,
});

const release = (
  update: UpdateCheckResponse | null,
  j: UpdateJobStatus | null = null,
  local: Partial<FlowLocal> = {},
  isAdmin = true,
) => releaseFlow({ version: null, update, job: j, isAdmin }, { ...NO_LOCAL, ...local });

describe("updateModeFor", () => {
  it("updates the shell's own window through the shell and every other session through the server", () => {
    expect(updateModeFor({ sessionVia: "desktop" })).toBe("client");
    expect(updateModeFor({ sessionVia: "password" })).toBe("release");
    expect(updateModeFor({ sessionVia: "setup" })).toBe("release");
    expect(updateModeFor({ sessionVia: "remote" })).toBe("release");
  });
});

describe("releaseFlow (an ordinary server)", () => {
  it("knows nothing until the check answers, and spins while a manual check runs", () => {
    expect(release(null)).toEqual({ kind: "unknown" });
    expect(release(null, null, { checking: true })).toEqual({ kind: "checking" });
  });

  it("reads the check: disabled, failed, offered, or current", () => {
    expect(release(check({ disabled: true, updateAvailable: false }))).toEqual({
      kind: "disabled",
    });
    expect(release(check({ error: "network", updateAvailable: false }))).toMatchObject({
      kind: "error",
      retry: "check",
    });
    expect(release(check())).toEqual({
      kind: "available",
      version: "0.3.0",
      releaseUrl: check().releaseUrl,
      canInstall: true,
    });
    expect(release(check({ updateAvailable: false, latestVersion: "0.2.9" }))).toEqual({
      kind: "up-to-date",
      version: "0.2.9",
    });
  });

  it("offers a non-admin the release without the install", () => {
    expect(release(check(), null, {}, false)).toMatchObject({
      kind: "available",
      canInstall: false,
    });
  });

  it("bridges the download request until the job reports, then follows the job's progress", () => {
    expect(release(check(), null, { downloadRequested: true })).toEqual({
      kind: "downloading",
      version: "0.3.0",
      percent: null,
      phase: "resolving",
    });
    expect(release(check(), job({ state: "running", phase: "downloading", percent: 42 }))).toEqual({
      kind: "downloading",
      version: "0.3.0",
      percent: 42,
      phase: "downloading",
    });
    // A phase without a percentage is an indeterminate bar with the phase's caption.
    expect(release(check(), job({ state: "running", phase: "installing", percent: null }))).toEqual(
      { kind: "downloading", version: "0.3.0", percent: null, phase: "installing" },
    );
  });

  it("waits for the restart once the job installed, and says when that restart is the user's", () => {
    const done = job({
      state: "done",
      result: { status: "updated", output: "…", needsRestart: true },
    });
    expect(release(check(), done)).toEqual({ kind: "ready", version: "0.3.0", restart: "auto" });
    expect(release(check(), done, { restart: "manual" })).toEqual({
      kind: "ready",
      version: "0.3.0",
      restart: "manual",
    });
    expect(release(check(), done, { restart: "requested" })).toEqual({
      kind: "restarting",
      version: "0.3.0",
    });
  });

  it("surfaces a failed run with the command's output and a download retry", () => {
    const failed = job({
      state: "done",
      output: "Upgrade failed; the previous install was left in place.",
      result: {
        status: "failed",
        output: "Upgrade failed; the previous install was left in place.",
        needsRestart: false,
      },
    });
    expect(release(check(), failed)).toEqual({
      kind: "error",
      message: null,
      detail: "Upgrade failed; the previous install was left in place.",
      retry: "download",
    });
  });

  it("names why an install cannot update itself", () => {
    const notCli = job({
      state: "done",
      result: {
        status: "unsupported",
        reason: "not_launched_via_cli",
        output: "",
        needsRestart: false,
      },
    });
    expect(release(check(), notCli)).toEqual({
      kind: "unsupported",
      reason: { code: "not_launched_via_cli" },
    });
    const refused = job({
      state: "done",
      result: { status: "unsupported", output: "runs from a source checkout", needsRestart: false },
    });
    expect(release(check(), refused)).toEqual({
      kind: "unsupported",
      reason: { code: "cli_refused", detail: "runs from a source checkout" },
    });
  });
});

describe("clientFlow (the desktop shell's own window)", () => {
  it("says the app is not connected while no desktop app is linked, whatever snapshot is cached", () => {
    expect(clientFlow(null, NO_LOCAL, false)).toEqual({ kind: "unlinked" });
    expect(clientFlow(shell({ state: "available", version: "0.3.0" }), NO_LOCAL, false)).toEqual({
      kind: "unlinked",
    });
    // A requested restart unlinks the app as it quits: that still reads as the restart.
    expect(clientFlow(shell(), { ...NO_LOCAL, restart: "requested" }, false).kind).toBe(
      "restarting",
    );
  });

  it("knows nothing before the shell's first push, and spins on an armed check", () => {
    expect(clientFlow(null, NO_LOCAL)).toEqual({ kind: "unknown" });
    expect(clientFlow(null, { ...NO_LOCAL, checking: true })).toEqual({ kind: "checking" });
    expect(clientFlow(shell(), { ...NO_LOCAL, checking: true })).toEqual({ kind: "checking" });
  });

  it("offers a found release with its Releases page — nothing is fetched yet", () => {
    expect(clientFlow(shell({ state: "available", version: "0.3.0" }), NO_LOCAL)).toEqual({
      kind: "available",
      version: "0.3.0",
      releaseUrl: releaseUrlFor("0.3.0"),
      canInstall: true,
    });
  });

  it("bridges the download request until the shell's downloading frame, then follows its percentage", () => {
    expect(
      clientFlow(shell({ state: "available", version: "0.3.0" }), {
        ...NO_LOCAL,
        downloadRequested: true,
      }),
    ).toEqual({ kind: "downloading", version: "0.3.0", percent: null, phase: null });
    expect(
      clientFlow(shell({ state: "downloading", version: "0.3.0", percent: 42 }), NO_LOCAL),
    ).toEqual({ kind: "downloading", version: "0.3.0", percent: 42, phase: null });
  });

  it("waits for the restart once the build is downloaded, and reports the restart itself", () => {
    expect(clientFlow(shell({ state: "downloaded", version: "0.3.0" }), NO_LOCAL)).toEqual({
      kind: "ready",
      version: "0.3.0",
      restart: "auto",
    });
    expect(
      clientFlow(shell({ state: "downloaded", version: "0.3.0" }), {
        ...NO_LOCAL,
        restart: "requested",
      }),
    ).toEqual({ kind: "restarting", version: "0.3.0" });
  });

  it("a restart the shell did not make leaves the spinner for the restart step, as the user's", () => {
    expect(
      clientFlow(shell({ state: "downloaded", version: "0.3.0" }), {
        ...NO_LOCAL,
        restart: "manual",
      }),
    ).toEqual({ kind: "ready", version: "0.3.0", restart: "manual" });
  });

  it("carries the shell's own failure text, and names why a form cannot update itself", () => {
    expect(clientFlow(shell({ state: "error", message: "sha512 mismatch" }), NO_LOCAL)).toEqual({
      kind: "error",
      message: "sha512 mismatch",
      detail: null,
      retry: "check",
    });
    expect(
      clientFlow(shell({ state: "unsupported", reason: "linux-not-appimage" }), NO_LOCAL),
    ).toEqual({ kind: "unsupported", reason: { code: "linux-not-appimage" } });
    expect(clientFlow(shell({ state: "unsupported", reason: "dev" }), NO_LOCAL)).toEqual({
      kind: "unsupported",
      reason: { code: "dev" },
    });
  });
});

describe("updateButtonModel", () => {
  it("shows the button for a release this session can fetch, a download, a pending restart and a restart", () => {
    expect(
      updateButtonModel({
        kind: "available",
        version: "0.3.0",
        releaseUrl: null,
        canInstall: true,
      }),
    ).toEqual({ kind: "available", version: "0.3.0" });
    expect(
      updateButtonModel({ kind: "downloading", version: "0.3.0", percent: 42, phase: null }),
    ).toEqual({ kind: "downloading", version: "0.3.0", percent: 42 });
    expect(updateButtonModel({ kind: "ready", version: "0.3.0", restart: "manual" })).toEqual({
      kind: "ready",
      version: "0.3.0",
    });
    expect(updateButtonModel({ kind: "restarting", version: null })).toEqual({
      kind: "restarting",
      version: null,
    });
  });

  it("stays away when there is nothing to do here — idle, a check, a failure, an install that cannot update, a member's offer", () => {
    const away: UpdateFlow[] = [
      { kind: "unknown" },
      { kind: "unlinked" },
      { kind: "checking" },
      { kind: "disabled" },
      { kind: "up-to-date", version: "0.2.9" },
      { kind: "available", version: "0.3.0", releaseUrl: null, canInstall: false },
      { kind: "error", message: "boom", detail: null, retry: "download" },
      { kind: "unsupported", reason: { code: "dev" } },
    ];
    for (const flow of away) expect(updateButtonModel(flow), flow.kind).toBeNull();
  });

  it("spins only while something moves, not while it waits for the user", () => {
    expect(updateButtonBusy({ kind: "downloading", version: null, percent: null })).toBe(true);
    expect(updateButtonBusy({ kind: "restarting", version: "0.3.0" })).toBe(true);
    expect(updateButtonBusy({ kind: "available", version: "0.3.0" })).toBe(false);
    expect(updateButtonBusy({ kind: "ready", version: "0.3.0" })).toBe(false);
  });
});
