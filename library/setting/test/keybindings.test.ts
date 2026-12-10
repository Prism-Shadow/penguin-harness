/**
 * The account's keyboard shortcut overrides (`ui_prefs.keybindings`): the validator this
 * package owns. Its cases pin the documented shape and each bound.
 *
 * The route cases go through the real `PUT /api/me/prefs`, whose route group and ui_prefs
 * merge live with the server's account surface; those stay with the server suite
 * (packages/server/test/keybindings.test.ts).
 */
import { describe, expect, it } from "vitest";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import {
  KEYBINDINGS_BYTES_MAX,
  KEYBINDINGS_CHORD_MAX,
  KEYBINDINGS_ID_MAX,
  KEYBINDINGS_SECTION_MAX,
  validateKeybindings,
} from "../src/keybindings.js";

const rejects = (value: unknown, pattern: RegExp): void => {
  try {
    validateKeybindings(value);
  } catch (err) {
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).status).toBe(400);
    expect((err as HttpError).code).toBe("invalid_keybindings");
    expect((err as HttpError).message).toMatch(pattern);
    return;
  }
  throw new Error(`expected ${JSON.stringify(value)} to be rejected`);
};

describe("validateKeybindings", () => {
  it("accepts the documented shape and returns it normalized", () => {
    const doc = {
      v: 1,
      mac: { "terminal.close": "Mod+Alt+KeyW", "editor.save": null },
      windows: { "dock.toggleRight": "Mod+Alt+KeyB" },
      linux: { "future.command.here": "F5" },
    };
    expect(validateKeybindings(doc)).toEqual(doc);
    expect(validateKeybindings({ v: 1 })).toEqual({ v: 1 });
  });

  it("drops sections it does not know rather than storing them", () => {
    expect(validateKeybindings({ v: 1, ios: { "terminal.close": "Mod+KeyW" }, extra: 1 })).toEqual({
      v: 1,
    });
  });

  it("rejects a non-object, a wrong version and a malformed section", () => {
    rejects(null, /must be an object/);
    rejects([], /must be an object/);
    rejects("Mod+KeyW", /must be an object/);
    rejects({ v: 2 }, /v must be 1/);
    rejects({}, /v must be 1/);
    rejects({ v: 1, mac: [] }, /mac must be an object/);
    rejects({ v: 1, mac: null }, /mac must be an object/);
  });

  it("rejects an id outside the grammar or over the length cap", () => {
    rejects({ v: 1, mac: { terminal: null } }, /invalid command id/);
    rejects({ v: 1, mac: { "Terminal.close": null } }, /invalid command id/);
    rejects({ v: 1, mac: { "terminal..close": null } }, /invalid command id/);
    rejects({ v: 1, mac: { "terminal.close ": null } }, /invalid command id/);
    const long = `a.${"b".repeat(KEYBINDINGS_ID_MAX)}`;
    rejects({ v: 1, mac: { [long]: null } }, /invalid command id/);
  });

  it("rejects a chord outside the grammar, a non-string, or one over the length cap", () => {
    rejects({ v: 1, mac: { "terminal.close": "Cmd-W" } }, /must be null or a chord string/);
    rejects(
      { v: 1, mac: { "terminal.close": "Shift+Mod+KeyW" } },
      /must be null or a chord string/,
    );
    rejects({ v: 1, mac: { "terminal.close": 7 } }, /must be null or a chord string/);
    rejects({ v: 1, mac: { "terminal.close": "" } }, /must be null or a chord string/);
    rejects(
      { v: 1, mac: { "terminal.close": `Mod+${"K".repeat(KEYBINDINGS_CHORD_MAX)}` } },
      /must be null or a chord string/,
    );
  });

  it("rejects more entries than a section may hold, and a document over the byte cap", () => {
    const tooMany = Object.fromEntries(
      Array.from({ length: KEYBINDINGS_SECTION_MAX + 1 }, (_, i) => [`cmd.c${i}`, null]),
    );
    rejects({ v: 1, mac: tooMany }, /at most/);
    // Three full sections of maximal ids and chords exceed the byte cap while each stays legal.
    const id = (i: number) =>
      `a.${"b".repeat(KEYBINDINGS_ID_MAX - 4)}${String(i).padStart(2, "0")}`;
    const chord = `Mod+${"K".repeat(KEYBINDINGS_CHORD_MAX - 4)}`;
    const big = Object.fromEntries(
      Array.from({ length: KEYBINDINGS_SECTION_MAX }, (_, i) => [id(i), chord]),
    );
    expect(JSON.stringify({ v: 1, mac: big, windows: big, linux: big }).length).toBeGreaterThan(
      KEYBINDINGS_BYTES_MAX,
    );
    rejects({ v: 1, mac: big, windows: big, linux: big }, /bytes/);
  });
});
