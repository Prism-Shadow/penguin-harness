// @vitest-environment jsdom
/**
 * The shield over a page an agent drives (components/feedback/driving-shield), on a real page.
 *
 * - Given the shield over a page, when the user presses on the page, then the press goes no
 *   further (its default is prevented) and the notice comes in again, once per press.
 * - Given the shield, when the user opens the context menu on the page, then no menu opens.
 * - Given the notice, when the user presses Take control, then the action runs once and the press
 *   is not counted as a press on the page.
 * - The notice says what is going on, its button is in the Tab order while the notice is hidden,
 *   and only a preview shows it without the pointer over the page.
 */
import { act, createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DrivingShield } from "../src/components/feedback/driving-shield/driving-shield";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const NOTICE = "An agent is operating this page";

async function shield(showNotice = false) {
  let taken = 0;
  await mount(
    createElement(DrivingShield, {
      notice: NOTICE,
      actionLabel: "Take control",
      actionHint: "Pause the agent and use the page yourself",
      onAction: () => {
        taken += 1;
      },
      showNotice,
    }),
  );
  return { taken: () => taken };
}

const cover = () => document.querySelector<HTMLElement>('[data-testid="driving-shield"]')!;
const notice = () => document.querySelector<HTMLElement>('[data-testid="driving-shield-notice"]')!;
const button = () =>
  document.querySelector<HTMLButtonElement>('[data-testid="driving-shield-take-control"]')!;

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
  it("keeps a press off the page and brings the notice in again for each one", async () => {
    await shield();
    expect(notice().dataset.presses).toBe("0");
    expect(notice().hasAttribute("data-presence")).toBe(false);
    const first = await dispatch(cover(), pointerDown());
    expect(first.defaultPrevented).toBe(true);
    expect(notice().dataset.presses).toBe("1");
    expect(notice().dataset.presence).toBe("enter");
    await dispatch(cover(), pointerDown());
    expect(notice().dataset.presses).toBe("2");
  });

  it("opens no context menu over the page", async () => {
    await shield();
    const menu = await dispatch(
      cover(),
      new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    expect(menu.defaultPrevented).toBe(true);
  });

  it("takes control from the notice's button, which is no press on the page", async () => {
    const { taken } = await shield();
    await dispatch(button(), pointerDown());
    await act(async () => {
      button().click();
    });
    expect(taken()).toBe(1);
    expect(notice().dataset.presses).toBe("0");
  });

  it("says what is going on, keeps its button reachable by Tab, and shows it unhovered only as a preview", async () => {
    await shield();
    expect(notice().textContent).toContain(NOTICE);
    expect(button().tabIndex).toBe(0);
    expect(cover().hasAttribute("data-notice")).toBe(false);
    await unmountAll();
    await shield(true);
    expect(cover().dataset.notice).toBe("shown");
  });
});
