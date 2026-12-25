import { describe, expect, it } from "vitest";
import {
  modelVisiblePath,
  stripWindowsExtendedPrefix,
} from "../src/internal/model-visible-path.js";

describe("modelVisiblePath", () => {
  it("strips Win32 extended-length drive and UNC prefixes without touching device paths", () => {
    expect(stripWindowsExtendedPrefix("\\\\?\\C:\\Users\\x\\report.log")).toBe(
      "C:\\Users\\x\\report.log",
    );
    expect(stripWindowsExtendedPrefix("\\\\?\\UNC\\server\\share\\report.log")).toBe(
      "\\\\server\\share\\report.log",
    );
    expect(stripWindowsExtendedPrefix("\\\\?\\unc\\server\\share\\report.log")).toBe(
      "\\\\server\\share\\report.log",
    );
    expect(stripWindowsExtendedPrefix("\\\\?\\Volume{guid}\\file")).toBe(
      "\\\\?\\Volume{guid}\\file",
    );
  });

  it.skipIf(process.platform === "win32")(
    "passes POSIX paths through, including backslash filename characters",
    () => {
      expect(modelVisiblePath("/tmp/a path/report.log")).toBe("/tmp/a path/report.log");
      expect(modelVisiblePath("/tmp/we\\ird.log")).toBe("/tmp/we\\ird.log");
    },
  );

  it.skipIf(process.platform !== "win32")(
    "spells ordinary, UNC, and extended-length Windows paths with forward slashes",
    () => {
      expect(modelVisiblePath("C:\\Users\\x\\a path\\report.log")).toBe(
        "C:/Users/x/a path/report.log",
      );
      expect(modelVisiblePath("\\\\server\\share\\report.log")).toBe("//server/share/report.log");
      expect(modelVisiblePath("\\\\?\\C:\\Users\\x\\report.log")).toBe("C:/Users/x/report.log");
      expect(modelVisiblePath("\\\\?\\UNC\\server\\share\\report.log")).toBe(
        "//server/share/report.log",
      );
    },
  );
});
