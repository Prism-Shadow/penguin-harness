// @vitest-environment jsdom
/**
 * Where the keyboard goes on arriving at a setting by its address (settings-anchor.ts).
 *
 * - Given a page being replaced (inert, still on screen) whose field still has focus, when the
 *   setting lands, then focus moves to the setting's first control.
 * - Given the same, when the setting draws its control only later, then focus moves to it then.
 * - Given a setting whose only control is disabled at first, when it is enabled, then it is
 *   focused.
 * - Given focus in a live field outside Settings, when the setting lands, then it stays there.
 */
import { afterEach, expect, it } from "vitest";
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

it("leaves focus in a field that stays on screen", async () => {
  await inTheOtherPage(false);
  await run(() => setStage("ready"));
  expect(focused()).toBe("TEXTAREA");
});
