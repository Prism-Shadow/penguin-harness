// @vitest-environment jsdom
/**
 * Where the keyboard goes on arriving at a setting by its address (settings-anchor.ts).
 *
 * - Given a page being replaced (inert, still on screen) whose field still has focus, when the
 *   setting lands, then focus moves to the setting's first control.
 * - Given the same, when the setting draws its control only later, then focus moves to it then.
 * - Given a setting whose only control is disabled at first, when it is enabled, then it is
 *   focused.
 * - Given a card that loads its fields and has its closed Save row (inert) already, when the fields
 *   are drawn, then the first one is focused: not the row's button, nor a step button out of the
 *   tab order.
 * - Given a row that explains itself behind a mark before its control, then the control is focused,
 *   not the mark.
 * - Given a control that takes no focus (its part not on screen), then the next one is focused.
 * - Given a picker that is invisible while its choices are on their way, when they are there, then
 *   it is focused.
 * - Given a row in a part that is in the page and not shown yet, then it is lit and focused once that
 *   part is shown, and not before.
 * - Given a slider whose handle is hidden until it is measured, when it is shown, then it is focused.
 * - Given a page that grows once the setting has landed (its fold is still opening), then the
 *   setting is placed again though it has not moved.
 * - Given a page that still waits for an answer after the moment it is given to settle, when the
 *   answer makes it grow, then the setting is placed again.
 * - Given a page being replaced that is not inert yet, when the setting lands in the same main area,
 *   then focus moves to it too.
 * - Given focus in a live field outside Settings, when the setting lands, then it stays there.
 */
import { afterEach, expect, it, vi } from "vitest";
import { createElement as h, useState } from "react";
import { mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { useSettingsAnchor } from "@prismshadow/penguin-library-setting/web/settings-anchor";

type Stage = "elsewhere" | "loading" | "disabled" | "ready";
let setStage: (stage: Stage) => void;

function Settings({ stage }: { stage: Stage }) {
  const root = useSettingsAnchor("storage", "visit");
  return h(
    "div",
    { ref: root },
    h(
      "section",
      { "data-settings-anchor": "storage" },
      stage === "loading" ? null : h("button", { disabled: stage === "disabled" }, "Refresh"),
    ),
  );
}

function App({ leaves }: { leaves: boolean }) {
  const [stage, set] = useState<Stage>("elsewhere");
  setStage = set;
  return h(
    "div",
    null,
    h("div", { inert: leaves && stage !== "elsewhere" }, h("textarea")),
    stage === "elsewhere" ? null : h(Settings, { stage }),
  );
}

const focused = () => document.activeElement?.tagName;

/** The app with the caret in the other page's field; `leaves` when Settings replaces that page. */
async function inTheOtherPage(leaves: boolean): Promise<void> {
  await mount(h(App, { leaves }));
  document.querySelector("textarea")!.focus();
  expect(focused()).toBe("TEXTAREA");
}

afterEach(unmountAll);

it("takes focus from the page it replaces", async () => {
  await inTheOtherPage(true);
  await run(() => setStage("ready"));
  expect(focused()).toBe("BUTTON");
});

it("takes focus from the page it replaces before that page is inert", async () => {
  await mount(h("main", null, h(App, { leaves: false })));
  document.querySelector("textarea")!.focus();
  await run(() => setStage("ready"));
  expect(focused()).toBe("BUTTON");
});

it("takes it when the setting draws its control later", async () => {
  await inTheOtherPage(true);
  await run(() => setStage("loading"));
  await run(() => setStage("ready"));
  await waitFor(() => focused() === "BUTTON");
});

it("takes it when the setting's control is enabled", async () => {
  await inTheOtherPage(true);
  await run(() => setStage("disabled"));
  expect(focused()).not.toBe("BUTTON");
  await run(() => setStage("ready"));
  await waitFor(() => focused() === "BUTTON");
});

/** A limits card: its closed Save row is there from the start, its fields when they are read. */
function Limits({ read }: { read: boolean }) {
  const root = useSettingsAnchor("limits", "visit");
  return h(
    "div",
    { ref: root },
    h(
      "section",
      { "data-settings-anchor": "limits" },
      read && h("button", { tabIndex: -1 }, "Decrease"),
      read && h("input", { "aria-label": "Limit", defaultValue: "100" }),
      h("div", { inert: true }, h("button", null, "Save")),
    ),
  );
}

it("waits for a card's fields rather than settling for its closed Save row", async () => {
  const card = await mount(h(Limits, { read: false }));
  expect(document.activeElement).toBe(document.body);
  await card.rerender(h(Limits, { read: true }));
  await waitFor(() => document.activeElement?.getAttribute("aria-label") === "Limit");
});

it("passes over a row's own explanation", async () => {
  function Row() {
    const root = useSettingsAnchor("row", "visit");
    return h(
      "div",
      { ref: root },
      h(
        "section",
        { "data-settings-anchor": "row" },
        h("span", { tabIndex: 0, "data-slot": "tooltip-trigger" }, "The browser has it too"),
        h("button", { "data-slot": "info-popover-trigger" }, "More info"),
        h("button", null, "Record"),
      ),
    );
  }
  await mount(h(Row));
  expect(document.activeElement?.textContent).toBe("Record");
});

it("goes on to the next control when one takes no focus", async () => {
  const refuses = (el: HTMLElement | null) => {
    if (el !== null) el.focus = () => {};
  };
  function Row() {
    const root = useSettingsAnchor("row", "visit");
    return h(
      "div",
      { ref: root },
      h(
        "section",
        { "data-settings-anchor": "row" },
        h("button", { ref: refuses }, "Hidden"),
        h("button", null, "Shown"),
      ),
    );
  }
  await mount(h(Row));
  expect(document.activeElement?.textContent).toBe("Shown");
});

it("takes it when a picker is shown whose choices were on their way", async () => {
  // What is invisible takes no focus in a browser; jsdom does not know that.
  const asShown = (el: HTMLElement | null) => {
    if (el === null) return;
    el.focus = () => {
      if (!el.classList.contains("invisible")) HTMLElement.prototype.focus.call(el);
    };
  };
  function Row({ choices }: { choices: boolean }) {
    const root = useSettingsAnchor("row", "visit");
    return h(
      "div",
      { ref: root },
      h(
        "section",
        { "data-settings-anchor": "row" },
        h("button", { ref: asShown, ...(choices ? {} : { className: "invisible" }) }, "Auto"),
      ),
    );
  }
  const row = await mount(h(Row, { choices: false }));
  expect(document.activeElement).toBe(document.body);
  await row.rerender(h(Row, { choices: true }));
  await waitFor(() => focused() === "BUTTON");
});

it("takes it when a slider shows its handle, hidden until it is measured", async () => {
  // What is invisible takes no focus in a browser; jsdom does not know that.
  const asShown = (el: HTMLElement | null) => {
    if (el === null) return;
    el.focus = () => {
      if (el.parentElement?.style.visibility !== "hidden") HTMLElement.prototype.focus.call(el);
    };
  };
  function Row({ measured }: { measured: boolean }) {
    const root = useSettingsAnchor("row", "visit");
    return h(
      "div",
      { ref: root },
      h(
        "section",
        { "data-settings-anchor": "row" },
        h(
          "div",
          { style: measured ? {} : { visibility: "hidden" } },
          h("input", { ref: asShown, type: "range" }),
        ),
      ),
    );
  }
  const row = await mount(h(Row, { measured: false }));
  expect(document.activeElement).toBe(document.body);
  await row.rerender(h(Row, { measured: true }));
  await waitFor(() => focused() === "INPUT");
});

it("leaves focus in a field that stays on screen", async () => {
  await inTheOtherPage(false);
  await run(() => setStage("ready"));
  expect(focused()).toBe("TEXTAREA");
});

it("places a row again while the page around it grows", async () => {
  const placed = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  let height = 100;
  const grows = vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => height);
  await mount(h(Limits, { read: true }));
  const landed = placed.mock.calls.length;
  height = 900;
  await waitFor(() => placed.mock.calls.length > landed, 60);
  placed.mockRestore();
  grows.mockRestore();
});

it.each([
  ["places a row again when a page that still loads grows late", true],
  ["lets a page that has settled grow as it likes", false],
])("%s", async (_, loading) => {
  const placed = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
  let height = 100;
  let later = 0;
  const now = performance.now.bind(performance);
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now() + later);
  const grows = vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(() => height);
  function Page() {
    const root = useSettingsAnchor("limits", "visit");
    return h(
      "div",
      { ref: root },
      loading && h("div", { "data-slot": "skeleton" }),
      h("section", { "data-settings-anchor": "limits" }, h("button", null, "Save")),
    );
  }
  await mount(h(Page));
  const frames = () => run(() => new Promise<void>((done) => setTimeout(done, 100)));
  await frames();
  later = 3000;
  await frames();
  const landed = placed.mock.calls.length;
  height = 900;
  await frames();
  expect(placed.mock.calls.length > landed).toBe(loading);
  for (const spy of [placed, clock, grows]) spy.mockRestore();
});

it("waits for a part of the page that is not shown yet", async () => {
  function Page({ arriving }: { arriving: boolean }) {
    const root = useSettingsAnchor("browser", "visit");
    return h(
      "div",
      { ref: root },
      h(
        "div",
        { "data-arriving": arriving || undefined },
        h("section", { "data-settings-anchor": "browser" }, h("button", null, "Connect")),
      ),
    );
  }
  const lit = () => document.querySelector("[data-highlight]") !== null;
  const page = await mount(h(Page, { arriving: true }));
  expect([lit(), focused()]).toEqual([false, "BODY"]);
  await page.rerender(h(Page, { arriving: false }));
  await waitFor(() => focused() === "BUTTON");
  expect(lit()).toBe(true);
});
