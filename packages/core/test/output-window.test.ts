/**
 * The bounded view of one call's output (execution/output-window.ts): what streams while the
 * tool works, what comes at the end, and what is saved of a cut output.
 */
import { describe, expect, it } from "vitest";
import { OutputWindow } from "../src/environment/execution/output-window.js";
import type { TruncatedToolOutputArchive } from "../src/environment/truncated-tool-output-archive.js";

/** An archive that keeps what it is given in memory. */
function memoryArchive(): { archive: TruncatedToolOutputArchive; saved: () => string | null } {
  let text: string | null = null;
  const capture = {
    append: (chunk: string) => (text = (text ?? "") + chunk),
    replace: (whole: string) => (text = whole),
    cancel: () => (text = null),
  };
  const archive = { startCapture: () => capture } as unknown as TruncatedToolOutputArchive;
  return { archive, saved: () => text };
}

/** Feeds `text` in pieces of `size` and returns what streamed live, and the closed output. */
function feed(window: OutputWindow, text: string, size: number) {
  let live = "";
  for (let i = 0; i < text.length; i += size) live += window.push(text.slice(i, i + size));
  return { live, ...window.close() };
}

describe("the output window", () => {
  const digits = "0123456789".repeat(30);

  it("shows a text that fits as it is, however it arrives", () => {
    for (const length of [0, 1, 99, 100, 101, 199, 200]) {
      const text = digits.slice(0, length);
      for (const size of [1, 7, 100, 300]) {
        const { live, visible, rest } = feed(new OutputWindow(200, null), text, size);
        expect(visible).toBe(text);
        expect(live + rest).toBe(text);
      }
    }
  });

  it("keeps the first and the last half of a longer text around a marker that counts it", () => {
    for (const size of [1, 7, 100, 300]) {
      const { live, visible, rest } = feed(new OutputWindow(20, null), digits, size);
      expect(visible).toBe(
        "0123456789\n[output truncated: kept first 10 and last 10 of 300 chars]\n0123456789",
      );
      expect(live).toBe("0123456789");
      expect(live + rest).toBe(visible);
    }
  });

  it("cuts beside a surrogate pair, never through it", () => {
    // Offset by one, so that both cuts fall into the middle of a pair.
    const text = `a${"😀".repeat(40)}b`;
    for (const size of [1, 2, 3, 100]) {
      const { live, visible, rest } = feed(new OutputWindow(20, null), text, size);
      expect(visible).toMatch(/^a(😀){4}\n\[.*kept first 9 and last 9 of 82 chars\]\n(😀){4}b$/u);
      expect(live + rest).toBe(visible);
    }
  });

  it("saves the whole text once some of it is cut, and nothing before", () => {
    for (const size of [1, 7, 300]) {
      const cut = memoryArchive();
      expect(feed(new OutputWindow(20, cut.archive), digits, size).capture).not.toBeNull();
      expect(cut.saved()).toBe(digits);

      const fits = memoryArchive();
      expect(feed(new OutputWindow(300, fits.archive), digits, size).capture).toBeNull();
      expect(fits.saved()).toBeNull();
    }
  });

  it("shows a tool's own complete message instead of its deltas", () => {
    const { archive, saved } = memoryArchive();
    const window = new OutputWindow(20, archive);
    window.push("draft");
    window.replace(digits);
    const { visible, rest } = window.close();
    expect(visible).toContain("of 300 chars]");
    // What streamed cannot be taken back, and is not repeated.
    expect(rest).toBe("");
    expect(saved()).toBe(digits);
  });

  it("without a limit streams everything at once and cuts nothing", () => {
    const window = new OutputWindow(0, null);
    expect(window.push(digits)).toBe(digits);
    expect(window.close()).toEqual({ visible: digits, rest: "", capture: null });
  });
});
