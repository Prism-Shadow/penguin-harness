// @vitest-environment jsdom
/**
 * What a page slot does once its page has left (lib/swap-fade.ts).
 *
 * leaveInPlace lets a slot its parent drops fade out where it stood (the motion audit's F5):
 * - Given a slot that is inert (it stopped being the shown page in an earlier commit) but still
 *   drawn, mid-fade, it is put back where it was, under what replaced it, and fades from the
 *   strength it was drawn at, on effects.through, rather than being cut.
 * - Given a slot that is not drawn (hidden, or at no strength), it just goes.
 * - Given a page that is to be cut, it is not put back.
 *
 * onceLeft tells when a page that left can go: after the wait, or, while it stands in for the one
 * arriving, one wait after that ends at the latest; and never once cancelled.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { leaveInPlace, onceLeft } from "../src/lib/swap-fade";

beforeAll(() => {
  document.documentElement.style.setProperty("--duration-spring-effects-through", "51ms");
  document.documentElement.style.setProperty("--ease-spring-effects-through", "linear");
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
    const arrived = document.createElement("div");
    parent.append(arrived);
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect([...parent.children]).toEqual([el, arrived]);
    expect(animate).toHaveBeenCalledTimes(1);
    const [keyframes, timing] = animate.mock.calls[0] as unknown as [
      { opacity: number[] },
      KeyframeAnimationOptions,
    ];
    expect(keyframes.opacity).toEqual([0.4, 0]);
    expect(timing.duration).toBe(51);
  });

  it("lets a hidden slot go", async () => {
    const { el, animate } = slot({ visibility: "hidden" });
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBeNull();
    expect(animate).not.toHaveBeenCalled();
  });

  it("lets a page at no strength yet go", async () => {
    const { el, animate } = slot({ opacity: "0" });
    leaveInPlace(el);
    el.remove();
    await Promise.resolve();
    expect(el.parentNode).toBeNull();
    expect(animate).not.toHaveBeenCalled();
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

describe("onceLeft", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("waits as long as the page stands", () => {
    const { el } = slot({});
    const done = vi.fn();
    el.dataset.stands = "";
    onceLeft(() => el, 232, done);
    vi.advanceTimersByTime(1000);
    expect(done).not.toHaveBeenCalled();
    delete el.dataset.stands;
    vi.advanceTimersByTime(232);
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("tells once the wait is over, unless it was cancelled, also in a later round", () => {
    const { el } = slot({});
    const [done, never] = [vi.fn(), vi.fn()];
    onceLeft(() => null, 232, done);
    el.dataset.stands = "";
    const cancel = onceLeft(() => el, 232, never);
    vi.advanceTimersByTime(300);
    expect(done).toHaveBeenCalledTimes(1);
    cancel();
    delete el.dataset.stands;
    vi.advanceTimersByTime(1000);
    expect(never).not.toHaveBeenCalled();
  });
});
