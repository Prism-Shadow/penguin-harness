/** The components by name: which ones exist, and which ones hold no blocks of their own. */
import type { FloeName } from "./types.js";

/** `holds`: `blocks` (Markdown and components), `text` (a label), `nothing` (attributes only). */
const COMPONENTS: Readonly<Record<FloeName, "blocks" | "text" | "nothing">> = {
  Card: "blocks",
  Row: "blocks",
  Stack: "blocks",
  Grid: "blocks",
  Tabs: "blocks",
  Tab: "blocks",
  Details: "blocks",
  Stat: "nothing",
  Chart: "nothing",
  Steps: "blocks",
  Step: "blocks",
  Callout: "blocks",
  Progress: "nothing",
  Badge: "text",
  Timeline: "blocks",
  Event: "blocks",
  State: "nothing",
  Slider: "nothing",
  Select: "nothing",
  Choice: "nothing",
  Toggle: "nothing",
  Input: "nothing",
  Form: "blocks",
  Button: "text",
  Evolution: "nothing",
  Sessions: "nothing",
};

export const FLOE_NAMES = Object.keys(COMPONENTS) as readonly FloeName[];

export const isFloeName = (name: string): name is FloeName => Object.hasOwn(COMPONENTS, name);

/** Written with `/>`: its content is its attributes. */
export const holdsNothing = (name: FloeName): boolean => COMPONENTS[name] === "nothing";

export type FloeControlName = "Slider" | "Select" | "Choice" | "Toggle" | "Input";

export const isControl = (name: FloeName): name is FloeControlName =>
  name === "Slider" ||
  name === "Select" ||
  name === "Choice" ||
  name === "Toggle" ||
  name === "Input";

/** The closest of `names` to a misspelt one, or undefined when none is close. */
export function closest(name: string, names: readonly string[]): string | undefined {
  const wanted = name.toLowerCase();
  let best: string | undefined;
  let least = Math.max(1, Math.floor(wanted.length / 2.5)) + 1;
  for (const each of names) {
    const d = distance(wanted, each.toLowerCase());
    if (d < least) [best, least] = [each, d];
  }
  return best;
}

function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j]! + 1,
        next[j - 1]! + 1,
        row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length]!;
}
