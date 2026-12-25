/** @vitest-environment jsdom */
/**
 * An app page with unsaved words (lib/frame-unsaved.ts): only its own frame's word counts, its × and
 * its Reload wait for the app's question, a change of Project does too, and "discard" always goes
 * on, whatever the page says meanwhile. A page that says nothing is ended as before, at once.
 */
import { createElement as h, Fragment, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hasUnsaved } from "@prismshadow/penguin-kit";
import { endWhenAllowed } from "../src/lib/dock-close-guard";
import {
  hasUnsavedPages,
  leaveRunningPages,
  unsavedReportOf,
  useFrameUnsaved,
} from "../src/lib/frame-unsaved";
import { S } from "../src/lib/strings";
import { leavesUnsaved } from "../src/lib/unsaved/navigation-guard";
import { UnsavedPrompt } from "../src/lib/unsaved/unsaved-prompt";
import { button, click, dialogs, mount, run, settle, unmountAll } from "./helpers/dom";

const ORIGIN = window.location.origin;
const GUARD = ":app:quotes";

function Page({ guard, page }: { guard: string | null; page: string }) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const unsaved = useFrameUnsaved(frame, page, "one", guard);
  return h("iframe", { key: page, ref: frame, "data-unsaved": String(unsaved) });
}

const view = (guard: string | null, page = "first") =>
  h(Fragment, null, h(Page, { guard, page }), h(UnsavedPrompt));
const open = (guard: string | null = GUARD) => mount(view(guard));
const frame = () => document.querySelector("iframe")!;
const say = (data: unknown, from: { source?: Window | null; origin?: string } = {}) =>
  run(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        data,
        source: from.source === undefined ? frame().contentWindow : from.source,
        origin: from.origin ?? ORIGIN,
      }),
    ),
  );
const unsaved = (value: unknown) => ({ type: "penguin:unsaved", unsaved: value });
const leaveAsks = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

afterEach(async () => {
  await unmountAll();
});

describe("what a page says", () => {
  it("counts from its own frame and origin only, and only as true or false", async () => {
    await open();
    const own = frame().contentWindow!;
    const event = (data: unknown, source: Window = own, origin = ORIGIN) => ({
      data,
      source,
      origin,
    });
    expect(unsavedReportOf(event(unsaved(true)), own, ORIGIN)).toBe(true);
    expect(unsavedReportOf(event(unsaved("yes")), own, ORIGIN)).toBeNull();
    expect(unsavedReportOf(event({ type: "other", unsaved: true }), own, ORIGIN)).toBeNull();
    expect(unsavedReportOf(event(null), own, ORIGIN)).toBeNull();
    expect(unsavedReportOf(event(unsaved(true), window), own, ORIGIN)).toBeNull();
    expect(unsavedReportOf(event(unsaved(true), own, "https://else.test"), own, ORIGIN)).toBeNull();
    await say(unsaved(true), { source: window });
    expect(hasUnsavedPages()).toBe(false);
  });
});

describe("a running app", () => {
  it("ends at once while it has said nothing, or that all is saved", async () => {
    await open();
    const end = vi.fn();
    endWhenAllowed(GUARD, end);
    expect(end).toHaveBeenCalledTimes(1);
    await say(unsaved(true));
    await say(unsaved(false));
    endWhenAllowed(GUARD, end);
    expect(end).toHaveBeenCalledTimes(2);
    expect(leaveAsks()).toBe(false);
  });

  it("is ended after the app's question, and stays on 'keep editing'", async () => {
    await open();
    await say(unsaved(true));
    const end = vi.fn();
    await run(() => endWhenAllowed(GUARD, end));
    expect(dialogs()).toHaveLength(1);
    await click(button(S.common.keepEditing));
    expect(end).not.toHaveBeenCalled();
    await run(() => endWhenAllowed(GUARD, end));
    // What the page says meanwhile changes nothing.
    await say(unsaved(true));
    await click(button(S.common.discard));
    await settle();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it("asks before another Project and before the window goes, but is no form of the page around it", async () => {
    await open();
    await say(unsaved(true));
    expect(hasUnsaved()).toBe(false);
    expect(leaveAsks()).toBe(true);
    const step = vi.fn();
    await leaveRunningPages(step, "one");
    expect(step).toHaveBeenCalledTimes(1);
    await run(() => void leaveRunningPages(step, "two"));
    expect(step).toHaveBeenCalledTimes(1);
    await click(button(S.common.discard));
    await settle();
    expect(step).toHaveBeenCalledTimes(2);
  });

  it("holds the way to another Project's company, and no other page's", async () => {
    await open();
    const holds = (pathname: string) =>
      leavesUnsaved({
        currentLocation: { pathname: "/apps", search: "?app=quotes" },
        nextLocation: { pathname, search: "" },
      } as Parameters<typeof leavesUnsaved>[0]);
    expect(holds("/org/two")).toBe(false);
    await say(unsaved(true));
    expect(holds("/org/two")).toBe(true);
    expect(holds("/org/two/tickets")).toBe(true);
    expect(holds("/org/one/tickets")).toBe(false);
    expect(holds("/chat/new")).toBe(false);
  });

  it("has said nothing once another version of its page is in the frame", async () => {
    const app = await open();
    await say(unsaved(true));
    await app.rerender(view(GUARD, "second"));
    expect(hasUnsavedPages()).toBe(false);
    expect(leaveAsks()).toBe(false);
    // The new page speaks for itself.
    await say(unsaved(true));
    expect(hasUnsavedPages()).toBe(true);
  });

  it("leaves nothing behind once it is gone", async () => {
    const page = await open();
    await say(unsaved(true));
    await page.unmount();
    expect(hasUnsavedPages()).toBe(false);
    expect(leaveAsks()).toBe(false);
    const end = vi.fn();
    endWhenAllowed(GUARD, end);
    expect(end).toHaveBeenCalledTimes(1);
  });
});

it("counts as a form on a full page, which a change of address ends", async () => {
  await open(null);
  await say(unsaved(true));
  expect(hasUnsaved()).toBe(true);
  expect(hasUnsavedPages()).toBe(false);
  await say(unsaved(false));
  expect(hasUnsaved()).toBe(false);
});
