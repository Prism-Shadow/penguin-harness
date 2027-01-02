// @vitest-environment jsdom
/**
 * The copy button's feedback follows the WRITE: the check appears only once the clipboard
 * writer reports the text reached the clipboard, and a refused write leaves the control idle.
 * The tooltip names the action throughout and never flips to the result. The app's writer is
 * pinned by its own tests; this pins the one place its answer is consumed, so dropping the
 * `if (!ok) return;` guard in useCopied (back to an unconditional check) fails here.
 */
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ClipboardWriterProvider,
  CopyButton,
} from "../src/components/actions/copy-button/copy-button";
import { ICONS } from "../src/components/icons/icons";
import { button, mount, unmountAll } from "./helpers/dom";

const LABEL = "Copy session id";

/** Lets the write's resolution and the `.then` behind it run inside React's act boundary. */
async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 3; i++) await Promise.resolve();
  });
}

function glyphPath(control: HTMLButtonElement): string | null {
  return control.querySelector('svg path:not([data-part="duo"])')?.getAttribute("d") ?? null;
}

const write = vi.fn<(text: string) => Promise<boolean>>();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(async () => {
  await unmountAll();
  vi.useRealTimers();
  write.mockReset();
});

describe("CopyButton: the check follows the write", () => {
  it("shows no check when the write is refused", async () => {
    write.mockResolvedValue(false);
    await mount(
      createElement(
        ClipboardWriterProvider,
        { write },
        createElement(CopyButton, { text: "sess-42", label: LABEL }),
      ),
    );
    const control = button(LABEL);
    expect(control.getAttribute("data-tooltip")).toBe(LABEL);
    expect(glyphPath(control)).toBe(ICONS.copy);

    await act(async () => {
      control.click();
    });
    await flushMicrotasks();

    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]?.[0]).toBe("sess-42");
    expect(glyphPath(control)).toBe(ICONS.copy);
    expect(glyphPath(control)).not.toBe(ICONS.check);
  });

  it("shows the check once the write landed, and clears it after the window", async () => {
    write.mockResolvedValue(true);
    await mount(
      createElement(
        ClipboardWriterProvider,
        { write },
        createElement(CopyButton, { text: "sess-42", label: LABEL }),
      ),
    );
    const control = button(LABEL);

    await act(async () => {
      control.click();
    });
    await flushMicrotasks();

    expect(glyphPath(control)).toBe(ICONS.check);
    expect(control.getAttribute("data-tooltip")).toBe(LABEL);

    await act(async () => {
      vi.runAllTimers();
    });
    expect(glyphPath(control)).toBe(ICONS.copy);
  });
});
