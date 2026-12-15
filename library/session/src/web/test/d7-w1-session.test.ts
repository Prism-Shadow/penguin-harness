/**
 * Round d7 W1 session pins:
 *
 * - The home tray (draft-view.tsx): the spacer between Files and the machine picker is a bare
 *   `flex-1`, so on a narrow tray it keeps no width of its own beside the row's gaps (W1-01); the
 *   tray is still the `tray` container the pickers' narrow rules read (d47e38ae5).
 * - The subagent call graph (agent-topology-view.tsx): its well is the recessed `surface` plane,
 *   so its card nodes step up from it in dark (0.195 under 0.281) and light (0.97 under white),
 *   not the translucent muted fill that came out as light as the cards after the dark muted lift.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const source = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

it("keeps the tray a container and its spacer without a floor", () => {
  const draft = source("../chat/body/draft-view.tsx");
  expect(draft).toContain('<PromptInputTrayBar data-slot="draft-context" className="@container/tray">');
  expect(draft).toContain('<span aria-hidden className="flex-1" />');
  expect(draft).not.toContain('className="min-w-2 flex-1"');
  // The machine picker still drops its name on a narrow tray (E3).
  expect(draft).toContain('className="min-w-0 truncate @max-[26rem]/tray:hidden">{machineName}');
});

it("puts the call graph's well on the recessed plane", () => {
  const view = source("../chat/agent-topology-view.tsx");
  expect(view).toContain("rounded-lg border bg-surface outline-none");
  expect(view).not.toContain("bg-muted/40");
});
