// @vitest-environment jsdom
/**
 * leaveInPlace (lib/swap-fade.ts), which lets a page slot its parent drops fade out where it
 * stood (the motion audit's F5):
 * - Given a slot that is inert (it stopped being the shown page in an earlier commit) but still
 *   drawn, mid-fade, it is put back over its place and fades from the strength it was drawn at,
 *   on effects.fast, rather than being cut.
 * - Given a slot that is not drawn (hidden, or a page still waiting to fade in), it just goes.
 * - Given a page still leaving from an earlier change, that one is finished first; one that left
 *   in the same change keeps its fade.
 * - Given a page that is to be cut, it is not put back.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leaveInPlace } from "../src/lib/swap-fade";

beforeAll(() => {
  document.documentElement.style.setProperty("--duration-spring-effects-fast", "153ms");
  document.documentElement.style.setProperty("--ease-spring-effects-fast", "linear");
});
afterEach(() => {
  document.body.replaceChildren();
});

function slot(style: Partial<CSSStyleDeclaration>) {
  const parent = document.createElement("main");
  const el = document.createElement("div");
  Object.assign(el.style, style);
  parent.append(el);
  document.body.append(parent);
  const animate = vi.fn(() => ({ finished: new Promise<void>(() => {}) }) as unknown as Animation);
  (el as unknown as { animate: typeof animate }).animate = animate;
  return { parent, el, animate };
}

describe("leaveInPlace", () => {
  it("fades an inert slot that is still drawn, from where its fade had got to", async () => {
    const { parent, el, animate } = slot({ opacity: "0.4" });
    el.inert = true;
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBe(parent);
    expect(animate).toHaveBeenCalledTimes(1);
    const [keyframes, timing] = animate.mock.calls[0] as unknown as [
      { opacity: number[] },
      KeyframeAnimationOptions,
    ];
    expect(keyframes.opacity).toEqual([0.4, 0]);
    expect(timing.duration).toBe(153);
  });

  it("lets a hidden slot go", async () => {
    const { el, animate } = slot({ visibility: "hidden" });
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it("lets a page still waiting to fade in go", async () => {
    const { el, animate } = slot({ opacity: "0" });
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it("finishes a page still leaving from an earlier change", async () => {
    const { parent, el } = slot({ opacity: "1" });
    const leaving = (currentTime: number) => {
      const page = document.createElement("div");
      page.setAttribute("data-leaving", "");
      const finish = vi.fn();
      page.getAnimations = () => [{ currentTime, finish }] as unknown as Animation[];
      parent.append(page);
      return finish;
    };
    const earlier = leaving(40);
    const together = leaving(0);
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(earlier).toHaveBeenCalledTimes(1);
    expect(together).not.toHaveBeenCalled();
    expect(el.hasAttribute("data-leaving")).toBe(true);
  });

  it("does not put back a page that is cut", async () => {
    const { el, animate } = slot({ opacity: "1" });
    leaveInPlace(el, () => true);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });
});
