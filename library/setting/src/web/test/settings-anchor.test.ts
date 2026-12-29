// @vitest-environment jsdom
/**
 * Where the keyboard goes on arriving at a setting by its address (settings-anchor.ts): from the
 * page being replaced to the setting's first control, once it is drawn, and never out of a field
 * that stays on screen. A card's closed Save row, there before its fields, is not it.
 */
import { afterEach, expect, it } from "vitest";
import { createElement as h, useState } from "react";
import { mount, run, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import { useSettingsAnchor } from "@prismshadow/penguin-library-setting/web/settings-anchor";

type Stage = "elsewhere" | "loading" | "ready";
let setStage: (stage: Stage) => void;

function Settings({ stage }: { stage: Stage }) {
  const root = useSettingsAnchor("storage", "visit");
  return h(
    "div",
    { ref: root },
    h(
      "section",
      { "data-settings-anchor": "storage" },
      stage === "ready" && h("button", null, "Refresh"),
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

it("takes it when the setting draws its control later", async () => {
  await inTheOtherPage(true);
  await run(() => setStage("loading"));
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

it("leaves focus in a field that stays on screen", async () => {
  await inTheOtherPage(false);
  await run(() => setStage("ready"));
  expect(focused()).toBe("TEXTAREA");
});
