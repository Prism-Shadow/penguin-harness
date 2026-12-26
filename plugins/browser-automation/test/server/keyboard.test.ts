/**
 * Typing per character: each character gets the key a US keyboard types it with, Shift is held
 * over the characters that need it, the keystrokes come 35–110 ms apart, and only short plain
 * text goes this way — everything else is inserted at once.
 */
import { describe, expect, it } from "vitest";
import {
  MAX_KEYED_LENGTH,
  keyEventsFor,
  keystrokeFor,
  typesByKeys,
} from "../../src/server/keyboard.js";
import { seededRng } from "../../src/server/pointer-path.js";

describe("the key for a character", () => {
  it("is the US keyboard's: letters, digits, symbols, with Shift where it takes Shift", () => {
    expect(keystrokeFor("a")).toEqual({
      key: "a",
      code: "KeyA",
      keyCode: 65,
      unshifted: "a",
      shift: false,
    });
    expect(keystrokeFor("Z")).toEqual({
      key: "Z",
      code: "KeyZ",
      keyCode: 90,
      unshifted: "z",
      shift: true,
    });
    expect(keystrokeFor("7")).toMatchObject({ code: "Digit7", keyCode: 55, shift: false });
    expect(keystrokeFor("&")).toEqual({
      key: "&",
      code: "Digit7",
      keyCode: 55,
      unshifted: "7",
      shift: true,
    });
    expect(keystrokeFor(" ")).toMatchObject({ code: "Space", keyCode: 32, shift: false });
    expect(keystrokeFor("@")).toMatchObject({ code: "Digit2", shift: true });
    expect(keystrokeFor("?")).toMatchObject({ code: "Slash", unshifted: "/", shift: true });
    expect(keystrokeFor('"')).toMatchObject({ code: "Quote", unshifted: "'", shift: true });
    expect(keystrokeFor("~")).toMatchObject({ code: "Backquote", shift: true });
  });

  it("does not exist for other scripts, accents, emoji, tabs or newlines", () => {
    for (const char of ["é", "中", "😀", "\t", "\n", "€"]) expect(keystrokeFor(char)).toBeNull();
  });
});

describe("which text is typed key by key", () => {
  it("is short text made only of keyboard characters", () => {
    expect(typesByKeys("usb c hub, 2 pack!")).toBe(true);
    expect(typesByKeys("a".repeat(MAX_KEYED_LENGTH))).toBe(true);
    expect(typesByKeys("a".repeat(MAX_KEYED_LENGTH + 1))).toBe(false);
    expect(typesByKeys("")).toBe(false);
    expect(typesByKeys("耳机")).toBe(false);
    expect(typesByKeys("café")).toBe(false);
    expect(typesByKeys("line one\nline two")).toBe(false);
  });
});

describe("the key events", () => {
  const typed = (events: ReturnType<typeof keyEventsFor>) =>
    events
      .filter((e) => e.params.type === "keyDown")
      .map((e) => e.params.text)
      .join("");

  it("give a keyDown carrying the character and a keyUp for each character, in order", () => {
    const events = keyEventsFor("hi there", seededRng(1));
    expect(typed(events)).toBe("hi there");
    expect(events.map((e) => e.params.type)).toEqual(
      Array.from({ length: 8 }, () => ["keyDown", "keyUp"]).flat(),
    );
    expect(events[0]!.params).toMatchObject({
      type: "keyDown",
      key: "h",
      code: "KeyH",
      windowsVirtualKeyCode: 72,
      text: "h",
      unmodifiedText: "h",
      modifiers: 0,
    });
    expect(events[1]!.params).toEqual({
      type: "keyUp",
      key: "h",
      code: "KeyH",
      windowsVirtualKeyCode: 72,
      modifiers: 0,
    });
  });

  it("hold Shift over each run of shifted characters, and let it go after", () => {
    const events = keyEventsFor("aBC!d", seededRng(2));
    expect(typed(events)).toBe("aBC!d");
    const flow = events.map((e) =>
      e.params.key === "Shift"
        ? `shift-${String(e.params.type)}`
        : `${String(e.params.type)}:${String(e.params.key)}`,
    );
    expect(flow).toEqual([
      "keyDown:a",
      "keyUp:a",
      "shift-rawKeyDown",
      "keyDown:B",
      "keyUp:B",
      "keyDown:C",
      "keyUp:C",
      "keyDown:!",
      "keyUp:!",
      "shift-keyUp",
      "keyDown:d",
      "keyUp:d",
    ]);
    const shifted = events.filter((e) => ["B", "C", "!"].includes(String(e.params.key)));
    expect(shifted.every((e) => e.params.modifiers === 8)).toBe(true);
    expect(events.find((e) => e.params.key === "!")!.params).toMatchObject({
      code: "Digit1",
      unmodifiedText: "1",
    });
    // Text that ends shifted still lets Shift go.
    expect(keyEventsFor("OK", seededRng(3)).at(-1)!.params).toMatchObject({
      type: "keyUp",
      key: "Shift",
    });
  });

  it("come 35–110 ms apart from one keystroke to the next, never all at once", () => {
    const events = keyEventsFor("abcdefghijklmnop", seededRng(4));
    let at = 0;
    const downs: number[] = [];
    for (const event of events) {
      at += event.delayMs;
      if (event.params.type === "keyDown") downs.push(at);
    }
    const gaps = downs.slice(1).map((t, i) => t - downs[i]!);
    expect(gaps.every((g) => g >= 35 - 1e-9 && g < 110)).toBe(true);
    expect(new Set(gaps.map(Math.round)).size).toBeGreaterThan(3);
    expect(events.every((e) => e.delayMs >= 0)).toBe(true);
  });

  it("are the same for the same seed", () => {
    expect(keyEventsFor("Same Text", seededRng(9))).toEqual(
      keyEventsFor("Same Text", seededRng(9)),
    );
  });
});
