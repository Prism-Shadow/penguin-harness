/**
 * Which account controls a session is offered (lib/account-menu.ts), decided by how the session
 * signed in — the server never says who started it.
 *
 * - A "desktop" session is the shell's own window, whatever started the server; no other
 *   session is.
 * - The shell's window opens a conversation, New chat and the sidebar's four pages in a window of
 *   their own, by their bare address, and nothing else; a browser opens anything.
 * - Change password is hidden in exactly one state, the shell's own window.
 * - The initial-password nag stays quiet in the shell's own window and speaks everywhere else.
 * - The current-password field is omitted for the shell's own window and first-login sessions,
 *   and kept for every session that signed in with a password.
 */
import { describe, expect, it } from "vitest";
import {
  isDesktopShellWindow,
  offersChangePassword,
  nagsAboutInitialPassword,
  omitsOldPassword,
  opensInOwnWindow,
} from "../src/lib/account-menu";

describe("isDesktopShellWindow", () => {
  it("is the shell's own window and nothing else", () => {
    // The rule the shell-only controls share — the client-update row, and Appearance's tray
    // switch, which reaches the chrome the page is drawn in.
    expect(isDesktopShellWindow({ sessionVia: "desktop" })).toBe(true);
    for (const sessionVia of ["password", "setup", "remote", "token"] as const) {
      expect(isDesktopShellWindow({ sessionVia }), sessionVia).toBe(false);
    }
  });
});

describe("opensInOwnWindow", () => {
  it("is what the shell opens in its window, and any page in a browser", () => {
    const chat = "/chat/session-2026-12-23-00-13-04-54ef561c";
    for (const path of [chat, "/chat/new", "/agents", "/apps", "/machines", "/plugins"])
      expect(opensInOwnWindow(path, { sessionVia: "desktop" }), path).toBe(true);
    for (const path of ["/app/project/agent/board", "/apps?app=board", "/org", "/settings"]) {
      expect(opensInOwnWindow(path, { sessionVia: "desktop" }), path).toBe(false);
      expect(opensInOwnWindow(path, { sessionVia: "password" }), path).toBe(true);
    }
  });
});

describe("offersChangePassword", () => {
  // The shell's own window has no login form and never shows the seed password; a session that
  // typed a real password, or claimed a first-login link, can change it.
  it.each([
    ["desktop", false],
    ["password", true],
    ["setup", true],
    ["remote", true],
  ] as const)("signed in via %s: offered %s", (sessionVia, offered) => {
    expect(offersChangePassword({ sessionVia })).toBe(offered);
  });
});

describe("nagsAboutInitialPassword", () => {
  it("keeps quiet in the shell's own window and speaks to every other session", () => {
    // The trail asks its reader to change a password they hold; a shell-minted session holds
    // none and the window offers no way to set one.
    expect(nagsAboutInitialPassword({ sessionVia: "desktop" })).toBe(false);
    expect(nagsAboutInitialPassword({ sessionVia: "password" })).toBe(true);
    expect(nagsAboutInitialPassword({ sessionVia: "setup" })).toBe(true);
  });
});

describe("omitsOldPassword", () => {
  it("omits the current-password field for the shell's own window and first-login sessions", () => {
    // For both, the account's current password was hashed and discarded unseen — demanding
    // it would dead-end the flow: a first-login claimer would face a field nobody on earth
    // can fill. Mirrors routes/me.ts.
    expect(omitsOldPassword({ sessionVia: "desktop" })).toBe(true);
    expect(omitsOldPassword({ sessionVia: "setup" })).toBe(true);
  });

  it("keeps the field for a session that signed in with a password", () => {
    expect(omitsOldPassword({ sessionVia: "password" })).toBe(false);
    expect(omitsOldPassword({ sessionVia: "remote" })).toBe(false);
  });
});
