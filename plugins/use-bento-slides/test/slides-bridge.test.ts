// A deck opened from a LAN address needs an independent editor token even without randomUUID.
// Editor and presentation save controls commit active text before requesting a workbench save.
// A key the App hears counts from this workbench's own window; the copy of one pressed in an app's
// page, which the App hears on its window, is nobody's.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  captureSave,
  connectSave,
  editorDocument,
  editorToken,
  pressedAround,
} from "../workbenches/slides/ui/bridge.js";

// Secure editors let Bento initialize its room. HTTP editors open the same saved document
// without a room; a template still gets its own new document id.
it("keeps the saved deck intact when an HTTP editor opens without live sharing", () => {
  const deck = { title: "Project review", docId: "original", slides: [] };
  expect(editorDocument(deck)).toEqual(deck);
  vi.stubGlobal("crypto", {});
  try {
    expect(editorDocument(deck)).toEqual({ ...deck, collab: { on: false } });
    expect(editorDocument({ ...deck, template: true })).toEqual({
      title: deck.title,
      slides: [],
      collab: { on: false },
    });
    expect(deck).toEqual({ title: "Project review", docId: "original", slides: [] });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("creates a new frame token on HTTP hosts that only offer getRandomValues", () => {
  const getRandomValues = crypto.getRandomValues.bind(crypto);
  vi.stubGlobal("crypto", { getRandomValues });
  try {
    const first = editorToken();
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(editorToken()).not.toBe(first);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe("saving from an embedded Bento editor or presentation", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["ctrlKey", "metaKey"])(
    "commits active text before requesting a save with %s",
    (modifier) => {
      const events = new EventTarget();
      const changes: string[] = [];
      vi.stubGlobal("window", events);
      vi.stubGlobal("document", {
        activeElement: { isContentEditable: true, blur: () => changes.push("commit") },
      });
      vi.stubGlobal("parent", {
        postMessage: (message: { type: string; token: string }) =>
          changes.push(message.type + "/" + message.token),
      });
      connectSave("open-deck", captureSave, "Save");
      const key = Object.assign(new Event("keydown", { cancelable: true }), {
        key: "s",
        [modifier]: true,
      });
      expect(events.dispatchEvent(key)).toBe(false);
      expect(changes).toEqual(["commit", "save/open-deck"]);
      const saveAs = Object.assign(new Event("keydown", { cancelable: true }), {
        key: "S",
        shiftKey: true,
        [modifier]: true,
      });
      expect(events.dispatchEvent(saveAs)).toBe(true);
      expect(changes).toHaveLength(2);
    },
  );

  it("intercepts the embedded file-save button alone", () => {
    const event = (dirty: boolean) => ({
      type: "click",
      target: {
        closest: (name: string) =>
          name === "button"
            ? { querySelector: (selector: string) => dirty && selector === ".ed-dirty" }
            : null,
      },
      preventDefault: vi.fn(),
      stopImmediatePropagation: vi.fn(),
    });
    const save = event(true);
    expect(captureSave(save)).toBe(true);
    expect(save.preventDefault).toHaveBeenCalledOnce();
    const other = event(false);
    expect(captureSave(other)).toBe(false);
    expect(other.preventDefault).not.toHaveBeenCalled();
  });
});

describe("a key pressed in the App around the page", () => {
  const button = new EventTarget();
  const host = Object.assign(new EventTarget(), { location: { pathname: "/apps" } });
  // As the browser's: anything that is no node throws.
  const win = {
    contains(target: unknown) {
      if (target === host) throw new TypeError("parameter 1 is not of type 'Node'");
      return target === button;
    },
  };
  const frame = (shown = true) => ({
    getClientRects: () => (shown ? [{}] : []),
    closest: () => win,
  });
  const from = (target: unknown) => ({ target });

  it("counts from the window around it, and nowhere else", () => {
    expect(pressedAround(from(button), frame(), host)).toBe(true);
    expect(pressedAround(from(new EventTarget()), frame(), host)).toBe(false);
    expect(pressedAround(from(button), frame(false), host)).toBe(false);
  });

  it("counts from the App's top row, and from no element, while the page's title stands there", () => {
    const body = new EventTarget();
    const around = Object.assign(host, { document: { body } });
    const row = Object.assign(new EventTarget(), { closest: () => row });
    const elsewhere = Object.assign(new EventTarget(), { closest: () => null });
    for (const [target, counts] of [
      [row, true],
      [body, true],
      [elsewhere, false],
    ] as const) {
      expect(pressedAround(from(target), frame(), around, true)).toBe(counts);
      expect(pressedAround(from(target), frame(), around, false)).toBe(false);
    }
  });

  it("is let pass when it is the copy of one pressed in an app's page", () => {
    expect(pressedAround(from(host), frame(), host)).toBe(false);
  });
});
