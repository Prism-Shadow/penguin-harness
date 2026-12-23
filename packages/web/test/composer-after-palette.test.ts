// @vitest-environment jsdom
/**
 * The composer's caret after the palette opened its page (composer-autofocus.ts with
 * lib/palette/palette-store.ts): a page an item goes to comes on screen while the panel is still
 * fading, its field still holding the keyboard. The composer waits for it to be gone.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement as h, useRef } from "react";
import { useComposerAutoFocus } from "@prismshadow/penguin-library-session/web/chat/composer-autofocus";
import { closePalette, openPalette, paletteGone } from "../src/lib/palette/palette-store";
import { mount, settle, unmountAll } from "./helpers/dom";

// The four things the hook reads of the web package, without the rest of it.
vi.mock("@prismshadow/penguin-web/internal", async () => ({
  COARSE_POINTER_QUERY: "(pointer: coarse)",
  ...(await import("../src/lib/kit-layers")),
  ...(await import("../src/lib/palette/palette-store")),
  usePageArrival: () => 0,
  usePaneFocus: () => true,
}));
vi.mock("@prismshadow/penguin-ui", () => ({ hasEscLayers: () => false }));

function Composer({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useComposerAutoFocus(ref, enabled);
  return h("textarea", { ref, defaultValue: "half a thought" });
}
const composer = () => document.querySelector("textarea")!;

/** The palette's panel as the page sees it: a dialog whose field has the keyboard. */
let panel: HTMLElement;

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(0), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  // Every element is drawn, which jsdom cannot say.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  panel = document.body.appendChild(document.createElement("div"));
  panel.setAttribute("role", "dialog");
  const field = panel.appendChild(document.createElement("input"));
  openPalette();
  field.focus();
});

afterEach(async () => {
  panel.remove();
  closePalette();
  paletteGone();
  await unmountAll();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a composer that comes on screen as the palette closes", () => {
  it("takes the keyboard once the panel is gone, with the caret where its text has it", async () => {
    closePalette();
    await mount(h(Composer));
    // Where the message box puts it: as it was left, or at the end (session-ui-state.test.ts).
    composer().setSelectionRange(5, 9);
    await settle();
    expect(document.activeElement).not.toBe(composer());
    panel.remove();
    await act(async () => paletteGone());
    expect(document.activeElement).toBe(composer());
    expect([composer().selectionStart, composer().selectionEnd]).toEqual([5, 9]);
  });

  it("does not wait for a panel that opened again, nor take the caret from it", async () => {
    closePalette();
    await mount(h(Composer));
    await settle();
    openPalette();
    await act(async () => paletteGone());
    expect(document.activeElement).not.toBe(composer());
  });

  it("does not wait for one that left the screen first", async () => {
    closePalette();
    await mount(h(Composer));
    await settle();
    await unmountAll();
    panel.remove();
    await act(async () => paletteGone());
    expect(document.activeElement).toBe(document.body);
  });
});
