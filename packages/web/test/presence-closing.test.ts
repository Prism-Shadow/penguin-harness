// @vitest-environment jsdom
/**
 * How a notice leaves (`usePresence`, lib/swap-fade.ts).
 *
 * - Given a notice with padding and a border, when it is no longer shown, it closes to nothing:
 *   neither is left to hold it open until it is taken out, and it is taken out once it has closed.
 *   The space over it closes too, which on a phone is the top bar's row.
 */
import { createElement as h, useRef } from "react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { usePresence } from "../src/lib/swap-fade";
import { mount, unmountAll, waitFor } from "./helpers/dom";

type Frames = Record<string, string[]>;
let played: Frames[];
let end: () => void;

beforeEach(() => {
  played = [];
  const finished = new Promise<void>((resolve) => (end = resolve));
  // jsdom plays no animations: this one says what it was asked to play, and ends on `end()`.
  Element.prototype.animate = function (frames) {
    played.push(frames as Frames);
    return { finished, cancel: () => undefined } as unknown as Animation;
  };
  // Nor has it media queries: motion is not reduced here.
  window.matchMedia = () => ({ matches: false }) as MediaQueryList;
  for (const name of ["effects-fast", "spatial-fast"])
    document.documentElement.style.setProperty(`--duration-spring-${name}`, "100ms");
});

afterEach(async () => {
  await unmountAll();
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(window, "matchMedia");
  document.documentElement.removeAttribute("style");
});

function Notice({ show }: { show: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  if (!usePresence(ref, show)) return null;
  const marginTop = show ? "0px" : "54px";
  const style = { padding: "9px 18px", border: "1px solid", height: "90px", marginTop };
  return h("div", { ref, style }, "A notice");
}

it("closes a notice with its padding and border, then takes it out", async () => {
  const { container, rerender } = await mount(h(Notice, { show: true }));
  await rerender(h(Notice, { show: false }));

  const closing = played.find((frames) => "height" in frames)!;
  const left = ["height", "paddingTop", "paddingBottom", "borderTopWidth", "borderBottomWidth"].map(
    (side) => closing[side]?.at(-1),
  );
  expect(left).toEqual(["0px", "0px", "0px", "0px", "0px"]);
  expect(closing["marginTop"]).toEqual(["54px", "0px"]);
  expect(container.textContent).toBe("A notice");
  end();
  await waitFor(() => container.textContent === "");
});
