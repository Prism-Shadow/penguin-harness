/**
 * New Window is offered in a window of the desktop app and nowhere else (lib/desktop-window.ts):
 * the session the shell minted for its own window, whatever started the server.
 */
import { describe, expect, it } from "vitest";
import { offersNewWindow } from "../src/lib/desktop-window";

describe("offersNewWindow", () => {
  it("is offered by the shell's own session only", () => {
    expect(offersNewWindow({ sessionVia: "desktop" })).toBe(true);
    // A browser signed in with a password may be on another machine.
    expect(offersNewWindow({ sessionVia: "password" })).toBe(false);
    expect(offersNewWindow({ sessionVia: "remote" })).toBe(false);
  });
});
