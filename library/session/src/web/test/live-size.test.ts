// @vitest-environment jsdom
/**
 * A size measured on every frame of a drag or a fold, held outside React (LiveSize).
 *
 * - A component that asks for a value made from the size renders when that value changes, not when
 *   the size does.
 * - The outline rail asks for its tick count and pitch: a composer folding under it, frame by
 *   frame, renders the rail only when another tick fits.
 */
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { railWindowHalf } from "@prismshadow/penguin-library-session/web/chat/outline-model";
import { LiveSize, useLiveSize } from "@prismshadow/penguin-ui";

it("renders for a changed answer, not for a changed size", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const size = new LiveSize();
  const seen: number[] = [];
  function Rail() {
    seen.push(useLiveSize(size, (height) => railWindowHalf(height ?? 0)));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(h(Rail)));
  act(() => size.set(200));
  const settled = seen.length;
  expect(seen.at(-1)).toBe(railWindowHalf(200));
  // 195 to 202 px: one window of ticks, whatever the height in between.
  expect(railWindowHalf(195)).toBe(railWindowHalf(202));
  for (const height of [201.5, 202, 198.25, 195]) act(() => size.set(height));
  expect(seen).toHaveLength(settled);
  act(() => size.set(120));
  expect(seen.at(-1)).toBe(railWindowHalf(120));
  expect(seen).toHaveLength(settled + 1);
  act(() => root.unmount());
  vi.unstubAllGlobals();
});
