import { describe, expect, it } from "vitest";
import { decideSigint } from "../src/commands/chat.js";

describe("decideSigint (Ctrl-C behavior state machine)", () => {
  it("approving -> deny (whether or not the buffer has content)", () => {
    expect(decideSigint("approving", false)).toBe("deny");
    expect(decideSigint("approving", true)).toBe("deny");
  });

  it("running -> abort (interrupts the current Task, does not exit)", () => {
    expect(decideSigint("running", false)).toBe("abort");
    expect(decideSigint("running", true)).toBe("abort");
  });

  it("idle + input -> clear (empties the buffer)", () => {
    expect(decideSigint("idle", true)).toBe("clear");
  });

  it("idle + no input -> confirm-exit (shows the y/N exit confirmation)", () => {
    expect(decideSigint("idle", false)).toBe("confirm-exit");
  });

  it("confirming-exit -> exit (a second Ctrl-C during confirmation exits immediately)", () => {
    expect(decideSigint("confirming-exit", false)).toBe("exit");
    expect(decideSigint("confirming-exit", true)).toBe("exit");
  });
});
