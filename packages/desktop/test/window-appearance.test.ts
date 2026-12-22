/**
 * The page's light/dark choice as the shell keeps it between launches.
 *
 * - Given nothing stored, or something that is not a mode, it reads as "system".
 * - Given a written mode, it reads back.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  WINDOW_APPEARANCE_FILE,
  readWindowAppearance,
  writeWindowAppearance,
} from "../src/window-appearance.js";

const dirs: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "penguin-appearance-"));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("window appearance", () => {
  it("reads as system with nothing stored, or nothing it understands", () => {
    const dir = tempDir();
    expect(readWindowAppearance(dir)).toBe("system");
    fs.writeFileSync(path.join(dir, WINDOW_APPEARANCE_FILE), "sepia\n");
    expect(readWindowAppearance(dir)).toBe("system");
  });

  it("reads back what was written", () => {
    const dir = path.join(tempDir(), "nested");
    writeWindowAppearance(dir, "dark");
    expect(readWindowAppearance(dir)).toBe("dark");
    writeWindowAppearance(dir, "light");
    expect(readWindowAppearance(dir)).toBe("light");
  });
});
