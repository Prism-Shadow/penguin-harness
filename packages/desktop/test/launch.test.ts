/**
 * Desktop startup and relaunch scenarios, independent of the Electron event loop.
 * - Given a fresh Windows launch, only the exact --start-in-tray switch opts into prewarming.
 * - Other platforms keep normal foreground startup and relaunch.
 * - Given a user relaunch before the shell bundle binds its callback, the first paint is visible.
 * - Given an already running shell, repeated prewarming is silent and every user launch wakes it.
 * - Given a disabled or unavailable tray, the prewarmed window comes forward once.
 * - Given a tray action or failed startup, retries continue in the foreground.
 * - Tray navigation during server discovery or sign-in opens the last requested path once.
 */
import { describe, expect, it, vi } from "vitest";
import { DesktopLaunch } from "../src/launch.js";

const background = ["PenguinHarness.exe", "--start-in-tray"];
const normal = ["PenguinHarness.exe"];

describe("DesktopLaunch", () => {
  it("only the exact startup switch prewarms a hidden window", () => {
    expect(new DesktopLaunch(normal, "win32").inTray).toBe(false);
    expect(new DesktopLaunch([...normal, "--start-in-tray=no"], "win32").inTray).toBe(false);
    expect(new DesktopLaunch(background, "win32").inTray).toBe(true);
  });

  it.each(["darwin", "linux"] as const)("keeps foreground launch on %s", (platform) => {
    const launch = new DesktopLaunch(background, platform);
    const show = vi.fn();
    launch.bind(show);
    expect(launch.inTray).toBe(false);
    launch.secondInstance(background);
    expect(show).toHaveBeenCalledOnce();
  });

  it("remembers a user launch that arrives before the shell bundle", () => {
    const launch = new DesktopLaunch(background, "win32");
    launch.secondInstance(normal);
    launch.bind(vi.fn());
    expect(launch.inTray).toBe(false);
  });

  it("repeat prewarming never steals focus, explicit relaunches always wake the window", () => {
    const launch = new DesktopLaunch(background, "win32");
    const show = vi.fn();
    launch.bind(show);
    launch.secondInstance(background);
    expect(launch.inTray).toBe(true);
    expect(show).not.toHaveBeenCalled();
    launch.secondInstance(normal);
    launch.secondInstance(background);
    expect(launch.inTray).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
    launch.secondInstance(normal);
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("falls back to a visible launch when tray creation fails or the icon goes away", () => {
    const launch = new DesktopLaunch(background, "win32");
    const show = vi.fn();
    launch.bind(show);
    launch.trayUnavailable();
    launch.trayUnavailable();
    expect(launch.inTray).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("keeps retries visible once a failure or tray navigation has raised the app", () => {
    const launch = new DesktopLaunch(background, "win32");
    launch.foreground();
    launch.secondInstance(background);
    expect(launch.inTray).toBe(false);
  });

  it("keeps a tray destination across server discovery and later starts on the root again", () => {
    const launch = new DesktopLaunch(background, "win32");
    launch.deferNavigation("/chat/new");
    expect(launch.inTray).toBe(false);
    launch.beginSignIn();
    launch.secondInstance(normal);
    expect(launch.waitingForSignIn).toBe(true);
    expect(launch.finishSignIn()).toBe("/chat/new");
    expect(launch.waitingForSignIn).toBe(false);
    launch.beginSignIn();
    expect(launch.finishSignIn()).toBe("/");
  });

  it("uses the last explicit destination when the cookie is still being written", () => {
    const launch = new DesktopLaunch(background, "win32");
    launch.beginSignIn();
    launch.deferNavigation("/chat/new");
    launch.deferNavigation("/models");
    launch.secondInstance(background);
    expect(launch.finishSignIn()).toBe("/models");
  });
});
