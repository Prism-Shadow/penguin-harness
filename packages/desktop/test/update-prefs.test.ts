/**
 * The automatic-check switch's file (src/update-prefs.ts).
 *
 * - Given no file, or one that holds no readable choice, automatic checks are on.
 * - Given a saved choice, the next start reads it back; saving replaces the one before.
 * - Given PENGUIN_UPDATE_CHECK=off, checks are off whatever was saved, and no other value counts.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_PREFS_FILE, readAutoCheck, writeAutoCheck } from "../src/update-prefs.js";

let dir = "";
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-update-prefs-"));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("the automatic-check switch on disk", () => {
  it("is on until someone turns it off", () => {
    expect(readAutoCheck(dir, {})).toBe("on");
    for (const content of ["", "not json", "null", "[]", '{"autoCheck":"off"}']) {
      fs.writeFileSync(path.join(dir, UPDATE_PREFS_FILE), content);
      expect(readAutoCheck(dir, {}), content).toBe("on");
    }
  });

  it("is read back as it was saved, in a folder that did not exist yet", () => {
    const fresh = path.join(dir, "not", "there");
    writeAutoCheck(fresh, false);
    expect(readAutoCheck(fresh, {})).toBe("off");
    writeAutoCheck(fresh, true);
    expect(readAutoCheck(fresh, {})).toBe("on");
  });

  it("is held off by PENGUIN_UPDATE_CHECK=off, and by nothing else in that variable", () => {
    writeAutoCheck(dir, true);
    expect(readAutoCheck(dir, { PENGUIN_UPDATE_CHECK: "off" })).toBe("off-by-env");
    expect(readAutoCheck(dir, { PENGUIN_UPDATE_CHECK: "on" })).toBe("on");
    expect(readAutoCheck(dir, { PENGUIN_UPDATE_CHECK: "" })).toBe("on");
  });
});
