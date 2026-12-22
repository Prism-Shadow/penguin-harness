/**
 * Round d7 W1 session pins:
 *
 * - The home's capsules (draft-view.tsx) float in the composer's pills row, which is the `tray`
 *   container the pickers' narrow rules read (d47e38ae5); no spacer or separator sits between
 *   capsules (W1-01 asked that a spacer keep no width of its own on a narrow row).
 * - The subagent call graph (agent-topology-view.tsx): its well is the recessed `surface` plane,
 *   so its card nodes step up from it in dark (0.195 under 0.281) and light (0.97 under white),
 *   not the translucent muted fill that came out as light as the cards after the dark muted lift.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

it("keeps the pills row the tray container, with no spacer between capsules", () => {
  const draft = source("../chat/body/draft-view.tsx");
  const input = source("../chat/chat-input.tsx");
  expect(input).toContain('<PromptInputPills className="@container/tray">');
  expect(draft).toContain("pills={pills}");
  expect(draft).not.toContain('className="min-w-2 flex-1"');
  expect(draft).not.toContain('<span aria-hidden className="flex-1" />');
});

it("names another machine in words, state included, and never by a coloured dot", () => {
  const fact = source("../chat/body/machine-fact.tsx");
  const draft = source("../chat/body/draft-view.tsx");
  const tray = source("../chat/body/session-tray.tsx");
  expect(fact).toContain("machineLinkWord(link)");
  // Out of reach on a narrow tray, the state stands and the name leaves the screen (E3).
  expect(fact).toContain('state !== null && "@max-[26rem]/tray:sr-only"');
  for (const row of [draft, tray]) {
    expect(row).toContain("<MachineFact");
    expect(row).not.toContain("StatusDot");
  }
});

it("puts the call graph's well on the recessed plane", () => {
  const view = source("../chat/agent-topology-view.tsx");
  expect(view).toContain("rounded-lg border bg-surface outline-none");
  expect(view).not.toContain("bg-muted/40");
});
