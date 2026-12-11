// @vitest-environment jsdom
/**
 * The shield over a page an agent drives (components/feedback/driving-shield), on a real page.
 *
 * - Given the shield over a page, when the user presses on the page, then the press goes no
 *   further (its default is prevented) and the owner hears of it, once per press.
 * - Given the shield, when the user opens the context menu on the page, then no menu opens.
 * - Given a shield with no one listening, a press is still kept off the page.
 */
import { act, createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DrivingShield } from "../src/components/feedback/driving-shield/driving-shield";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const cover = () => document.querySelector<HTMLElement>('[data-testid="driving-shield"]')!;

async function dispatch(target: Element, event: Event): Promise<Event> {
  await act(async () => {
    target.dispatchEvent(event);
  });
  return event;
}

const pointerDown = () =>
  new (window.PointerEvent ?? window.MouseEvent)("pointerdown", {
    bubbles: true,
    cancelable: true,
  });

describe("the driving shield", () => {
  it("keeps each press off the page and tells the owner of it", async () => {
    let presses = 0;
    await mount(createElement(DrivingShield, { onPress: () => (presses += 1) }));
    const first = await dispatch(cover(), pointerDown());
    expect(first.defaultPrevented).toBe(true);
    await dispatch(cover(), pointerDown());
    expect(presses).toBe(2);
  });

  it("opens no context menu over the page", async () => {
    await mount(createElement(DrivingShield, {}));
    const menu = await dispatch(
      cover(),
      new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    expect(menu.defaultPrevented).toBe(true);
  });

  it("keeps a press off the page with no one listening", async () => {
    await mount(createElement(DrivingShield, {}));
    expect((await dispatch(cover(), pointerDown())).defaultPrevented).toBe(true);
  });
});
