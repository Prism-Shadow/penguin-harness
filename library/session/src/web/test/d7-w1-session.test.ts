/**
 * Round d7 W1 session pins:
 *
 * - The home and a conversation say where a message goes in one row under the message box (the
 *   kit's PromptInputDetails), its words leaving one after another as it narrows.
 * - The subagent call graph (agent-topology-view.tsx): its well is the recessed `surface` plane,
 *   so its card nodes step up from it in dark (0.195 under 0.281) and light (0.97 under white),
 *   not the translucent muted fill that came out as light as the cards after the dark muted lift.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** The steps at which a source's words leave the row, in the order they stand in it. */
const steps = (text: string) => [...text.matchAll(/data-leave="(\d)"/g)].map((m) => Number(m[1]));

it("lets the row's words go one at a time: machine, Agent, permission, level, family, folder, model", () => {
  // The word for a machine out of reach goes last of all.
  expect(steps(source("../chat/body/machine-fact.tsx"))).toEqual([1, 8]);
  expect(steps(source("../../../../agent/src/web/agents/agent-select.tsx"))).toEqual([2]);
  expect(steps(source("../chat/permission-select.tsx"))).toEqual([3]);
  // The conversation's row: its Agent, and its folder's name, which is cut before it leaves.
  const details = source("../chat/body/session-details.tsx");
  expect(steps(details)).toEqual([2, 6]);
  expect(details).toContain('data-shorten="5"');
  // The model's own name is the last name to go; the gauge has no step at all.
  expect(steps(source("../../../../model/src/web/model-picker/model-select.tsx")).sort()).toEqual([
    4, 5, 7,
  ]);
  expect(steps(source("../chat/context-gauge.tsx"))).toEqual([]);
});

it("names the machine in words, its state included, and never by a coloured dot", () => {
  const fact = source("../chat/body/machine-fact.tsx");
  expect(fact).toContain("machineLinkWord(link)");
  expect(fact).toContain('{state !== null && <span data-leave="8">{state}</span>}');
  for (const file of ["draft-view", "session-details"]) {
    const row = source(`../chat/body/${file}.tsx`);
    expect(row).toContain("<MachineFact");
    expect(row).not.toContain("StatusDot");
  }
});

it("puts the call graph's well on the recessed plane", () => {
  const view = source("../chat/agent-topology-view.tsx");
  expect(view).toContain("rounded-lg border bg-surface focus-visible:outline-2");
  // `outline-none` beside it would set the ring's style to none and hide it from the keyboard.
  expect(view).not.toContain("bg-surface outline-none");
  expect(view).not.toContain("bg-muted/40");
});
