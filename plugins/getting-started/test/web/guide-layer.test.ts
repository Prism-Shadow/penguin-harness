// @vitest-environment jsdom
/**
 * The new-user guide on screen (plugins/getting-started/src/web/guide-layer.tsx), against a server
 * faked at `fetch` and the face's stand-in host, which records where a button leads.
 *
 * - Given an open guide, the first undone step is the one open, with one line, its button and
 *   Skip; opening another closes it. Pressing a step's button leads to its place — a new chat with
 *   the message written, or the Self-Evolution Workbench at its example, or that plugin's page
 *   while no Agent has it — and folds the panel. Nothing ticks a step but the server's answer.
 * - Given a self-evolution at work, its row says so, its button leads to its conversation, and
 *   the next step is the open one. Once the server saw it end, the row is done.
 * - Given a step someone else has to act for, it is listed and says whose it is, without a button; a
 *   step the reader can take opens before it, and it can be skipped.
 * - Given Skip, the step is passed and the next one opens; the server is told which.
 * - Given Close, the guide leaves the screen and the server keeps it closed; refused, it is back.
 * - Given a folded guide, only the pill is shown, with the count; pressing it opens the panel.
 * - Given no room for the panel, the pill stands in for it, and pressing it opens the panel in the
 *   room there is.
 * - Given nothing left to do, the closing line shows once and the guide is kept as finished; a
 *   guide shown again from Settings stays open instead.
 * - Given a closed guide, or a server that does not answer, nothing is shown.
 * - Its word on the first run: pending until the first answer, active while it is on screen with
 *   the model still to set up, else idle.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { provideTestHost, type TestHostRecord } from "@prismshadow/penguin-web-plugin/testing";
import {
  button,
  click,
  hasButton,
  mount,
  run,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FakeFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { GuidePatch, GuideResponse, GuideStep } from "../../src/types";
import { GuideLayer } from "../../src/web/guide-layer";
import { firstRunGuide, loadGuide } from "../../src/web/guide-state";
import { guideSettingsPage } from "../../src/web/settings-page";
import { S } from "../../src/web/strings";

const STEPS: GuideStep[] = [
  { id: "model", state: "done" },
  {
    id: "message",
    state: "todo",
    target: { prompt: { text: "What can you do?", textZh: "你能做什么？" } },
  },
  {
    id: "evolve",
    state: "todo",
    target: { agentId: "default_agent", workbenchId: "benchmark", at: "/example-benchmark" },
  },
  { id: "app", state: "todo", target: { plugin: "daily-draw" } },
];

/** The server's guide, changed by the browser's patches the way the plugin's routes change it. */
let guide: GuideResponse;
let fetch: FakeFetch;
let host: TestHostRecord;

function serve(start: GuideResponse) {
  guide = start;
  fetch = stubFetch((request) => {
    if (request.path !== "/api/getting-started") return apiError(404, "not_found");
    if (request.method === "PATCH") {
      const patch = request.body as GuidePatch;
      if ("view" in patch) guide = { ...guide, view: patch.view };
      else {
        guide = {
          ...guide,
          steps: guide.steps.map((s) => (s.id === patch.skip ? { ...s, state: "skipped" } : s)),
        };
      }
    }
    return json(guide);
  });
}

const set = (id: GuideStep["id"], step: Partial<GuideStep>) => {
  guide = { ...guide, steps: guide.steps.map((s) => (s.id === id ? { ...s, ...step } : s)) };
};
const all = (state: GuideStep["state"]) => STEPS.map((s) => ({ ...s, state }));
const patches = () => fetch.requests.filter((r) => r.method === "PATCH").map((r) => r.body);
const panel = () => document.querySelector<HTMLElement>("[data-guide-panel]");
const pill = () => document.querySelector<HTMLElement>("[data-guide-pill]");
const closing = () => document.querySelector<HTMLElement>("[data-guide-closing]");
/** The panel is drawn and the reader can use it (it is measured out of sight first). */
const panelShown = () => panel() !== null && panel()!.closest("[inert]") === null;
const row = (id: string) => document.querySelector<HTMLElement>(`[data-guide-step="${id}"]`)!;
const isOpen = (id: string) => row(id).querySelector('[aria-expanded="true"]') !== null;

async function show(start: GuideResponse, ready: () => boolean) {
  serve(start);
  await mount(h(GuideLayer));
  await waitFor(ready);
}
/** The window comes back, which reads the guide again. */
async function comeBack(ready: () => boolean) {
  window.dispatchEvent(new Event("focus"));
  await waitFor(ready);
}

describe("the new-user guide", () => {
  beforeEach(() => {
    host = provideTestHost();
  });
  afterEach(unmountAll);

  it("opens one step at a time", async () => {
    await show({ view: "open", steps: STEPS }, panelShown);
    expect(isOpen("message")).toBe(true);
    expect(isOpen("evolve")).toBe(false);
    expect(panel()!.textContent).toContain("1/4");
    await click(row("app").querySelector("button")!);
    expect(isOpen("app")).toBe(true);
    expect(isOpen("message")).toBe(false);
  });

  it("leads to the place with everything prepared, and ticks nothing itself", async () => {
    await show({ view: "open", steps: STEPS }, panelShown);
    await click(button(S.steps.message.action));
    expect([STEPS[1]!.target!.prompt!.text, STEPS[1]!.target!.prompt!.textZh]).toContain(
      host.chats[0]!.text,
    );
    await waitFor(() => pill() !== null);
    expect(panel()).toBeNull();
    expect(pill()!.textContent).toBe("1/4");
    expect(patches()).toEqual([{ view: "folded" }]);
  });

  it("opens the Workbench at its example, or its plugin's page while no agent has it", async () => {
    await show({ view: "open", steps: STEPS }, panelShown);
    await click(row("evolve").querySelector("button")!);
    await click(button(S.steps.evolve.action));
    const opened = new URL(host.addresses[0]!, "http://local");
    expect(opened.pathname).toBe("/apps");
    expect(Object.fromEntries(opened.searchParams)).toEqual({
      app: "default_agent/benchmark",
      at: "/example-benchmark",
    });
    await unmountAll();

    const steps: GuideStep[] = [
      { id: "evolve", state: "todo", target: { plugin: "rsi-workbench" } },
    ];
    await show({ view: "open", steps }, panelShown);
    await click(button(S.steps.evolveInstall.action));
    expect(host.addresses[1]).toBe("/plugins?plugin=rsi-workbench");
  });

  it("lets the reader carry on while a self-evolution is at work, then ticks it", async () => {
    const steps = [
      { id: "message", state: "done" },
      { id: "evolve", state: "running", target: { sessionId: "s-run" } },
      { id: "app", state: "todo", target: { plugin: "daily-draw" } },
    ] satisfies GuideStep[];
    await show({ view: "open", steps }, panelShown);
    expect(row("evolve").textContent).toContain(S.states.running);
    expect(isOpen("app")).toBe(true);
    set("evolve", { state: "done" });
    await comeBack(() => row("evolve").dataset.state === "done");
    expect(panel()!.textContent).toContain("2/3");
  });

  it("opens the conversation a run is going on in, and does not finish before it ends", async () => {
    const steps = [
      { id: "message", state: "done" },
      { id: "evolve", state: "running", target: { sessionId: "s-run" } },
    ] satisfies GuideStep[];
    await show({ view: "open", steps }, panelShown);
    await click(row("evolve").querySelector("button")!);
    await click(button(S.steps.evolveRunning.action));
    expect(host.addresses).toEqual(["/chat/s-run"]);
    expect(closing()).toBeNull();
  });

  it("lists a step that is someone else's, says so and offers no button for it", async () => {
    const steps = [
      { id: "app", state: "todo", needs: "admin" },
      { id: "customise", state: "todo", target: { prompt: { text: "Make.", textZh: "做。" } } },
    ] satisfies GuideStep[];
    await show({ view: "open", steps }, panelShown);
    expect(isOpen("customise")).toBe(true);
    await click(row("app").querySelector("button")!);
    expect(row("app").textContent).toContain(S.needs.app);
    expect(hasButton(S.steps.app.action)).toBe(false);
    await click(button(S.skip));
    await waitFor(() => row("app").dataset.state === "skipped");
  });

  it("passes a skipped step", async () => {
    await show({ view: "open", steps: STEPS }, panelShown);
    await click(button(S.skip));
    await waitFor(() => isOpen("evolve"));
    expect(patches()).toEqual([{ skip: "message" }]);
    expect(row("message").dataset.state).toBe("skipped");
    expect(panel()!.textContent).toContain("1/4");
  });

  it("closes in one press, and comes back when the server refuses", async () => {
    await show({ view: "open", steps: STEPS }, panelShown);
    await click(button(S.close));
    await waitFor(() => panel() === null);
    expect(pill()).toBeNull();
    expect(guide.view).toBe("closed");
    await unmountAll();

    await show({ view: "open", steps: STEPS }, panelShown);
    fetch.answer((r) => (r.method === "PATCH" ? apiError(500, "internal") : json(guide)));
    await click(button(S.close));
    await waitFor(() => host.toasts.length > 0);
    expect(panelShown()).toBe(true);
  });

  it("is a pill while folded", async () => {
    await show({ view: "folded", steps: STEPS }, () => pill() !== null);
    expect(panel()).toBeNull();
    expect(pill()!.textContent).toBe("1/4");
    await click(pill()!);
    await waitFor(panelShown);
    expect(guide.view).toBe("open");
  });

  it("is a pill where the panel has no room, until the reader opens it", async () => {
    const tight = { right: 16, bottom: 16, maxWidth: 1000, maxHeight: 120, fits: false };
    host = provideTestHost({ usePageCorner: () => tight });
    await show({ view: "open", steps: STEPS }, () => pill() !== null);
    expect(panelShown()).toBe(false);
    await click(pill()!);
    await waitFor(panelShown);
    expect(pill()).toBeNull();
  });

  it("ends on one line, once", async () => {
    await show({ view: "folded", steps: all("skipped") }, () => closing() !== null);
    expect(pill()).toBeNull();
    await waitFor(() => guide.view === "finished");
    await click(button(S.close));
    expect(closing()).toBeNull();
  });

  it("is shown again from Settings, finished steps and all", async () => {
    serve({ view: "finished", steps: all("done") });
    const { Body } = guideSettingsPage;
    await mount(h("div", null, h(GuideLayer), h(Body as () => null)));
    await waitFor(() => document.querySelector('[role="switch"]') !== null);
    expect(panel()).toBeNull();
    await click(document.querySelector('[role="switch"]')!);
    await waitFor(panelShown);
    expect(closing()).toBeNull();
    expect(guide.view).toBe("open");
  });

  it("shows nothing while closed or without an answer", async () => {
    await show({ view: "closed", steps: [] }, () => firstRunGuide.status() !== "pending");
    expect(panel() ?? pill() ?? closing()).toBeNull();
    await unmountAll();
    stubFetch(() => apiError(500, "internal"));
    await mount(h(GuideLayer));
    await waitFor(() => firstRunGuide.status() === "idle");
    expect(panel() ?? pill() ?? closing()).toBeNull();
  });

  it("says whether it leads the first run", async () => {
    expect(firstRunGuide.status()).toBe("pending");
    const first: GuideStep[] = [{ id: "model", state: "todo" }, ...STEPS.slice(1)];
    await show({ view: "open", steps: first }, panelShown);
    expect(firstRunGuide.status()).toBe("active");
    set("model", { state: "done" });
    await run(() => loadGuide("default_project"));
    expect(firstRunGuide.status()).toBe("open");
    set("model", { state: "todo" });
    await run(() => loadGuide("default_project"));
    await click(button(S.close));
    expect(firstRunGuide.status()).toBe("idle");
    expect(hasButton(S.skip)).toBe(false);
  });
});
