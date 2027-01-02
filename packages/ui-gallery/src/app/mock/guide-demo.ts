/**
 * The new-user guide's demo (`/api/getting-started`): an account that knows the product, so the
 * guide stays put away until it is shown from Settings › Get started. It never ticks a step: in
 * the demo nothing is really done.
 */
import type {
  GuidePatch,
  GuideResponse,
  GuideStep,
  GuideView,
} from "@penguinharness/getting-started/types";
import type { DemoStore } from "./store";

const demos = new WeakMap<DemoStore, { view: GuideView; steps: GuideStep[] }>();

const start = (): { view: GuideView; steps: GuideStep[] } => ({
  view: "closed",
  steps: [
    { id: "model", state: "done" },
    { id: "message", state: "done" },
    {
      id: "evolve",
      state: "todo",
      target: { agentId: "default_agent", workbenchId: "benchmark", at: "/example-benchmark" },
    },
    {
      id: "app",
      state: "todo",
      target: {},
    },
    {
      id: "customise",
      state: "todo",
      target: {
        prompt: {
          text: "Make me a small app: a daily checklist.",
          textZh: "给我做一个小应用：每日清单。",
        },
      },
    },
    { id: "messaging", state: "todo", target: {} },
  ],
});

export function guideDemo(store: DemoStore, all: boolean, patch?: GuidePatch): GuideResponse {
  const demo = demos.get(store) ?? start();
  demos.set(store, demo);
  if (patch !== undefined) {
    if ("view" in patch) demo.view = patch.view;
    else {
      demo.steps = demo.steps.map((step) =>
        step.id === patch.skip && step.state === "todo" ? { ...step, state: "skipped" } : step,
      );
    }
  }
  const away = demo.view === "closed" || demo.view === "finished";
  return { view: demo.view, steps: away && !all ? [] : demo.steps };
}
