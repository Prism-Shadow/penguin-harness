/**
 * How the palette orders what the sources found (lib/palette/palette-arrange.ts): a match in a
 * name goes before a match in the grey detail, across sources.
 */
import { describe, expect, it } from "vitest";
import { arrangeSections, type SourceRows } from "../src/lib/palette/palette-arrange";
import { matchItems } from "../src/lib/palette/palette-match";
import type { PaletteItem } from "../src/lib/palette/palette-types";

const item = (title: string, more: Partial<PaletteItem> = {}): PaletteItem => ({
  id: `${title}|${more.detail ?? ""}`,
  title,
  run: () => undefined,
  ...more,
});

/** The sections as `heading: title, title`. */
function drawn(sources: SourceRows[], text: string, perSource = 5): string[] {
  return arrangeSections(
    sources.map((s) => ({ ...s, items: matchItems(s.items, text) })),
    text,
    { perSource, others: "others" },
  ).map((s) => `${s.heading}: ${s.items.map((i) => i.title).join(", ")}`);
}

const conversations = (...items: PaletteItem[]): SourceRows => ({
  id: "conversations",
  heading: "conversations",
  items,
});
const agents = (...items: PaletteItem[]): SourceRows => ({
  id: "agents",
  heading: "agents",
  items,
});
const commands = (...items: PaletteItem[]): SourceRows => ({
  id: "commands",
  heading: "commands",
  items,
});

describe("arrangeSections", () => {
  it("keeps the sources' own order while nothing is typed", () => {
    expect(
      drawn([conversations(item("One"), item("Two")), agents(item("General"))], "", 1),
    ).toEqual(["conversations: One", "agents: General"]);
  });

  it("puts an Agent's name before the conversations that only name it in their detail", () => {
    expect(
      drawn(
        [
          conversations(
            item("Plan the week", { detail: "General / notes" }),
            item("Fix the dock", { detail: "General / dock" }),
          ),
          agents(item("General")),
        ],
        "general",
      ),
    ).toEqual(["agents: General", "conversations: Plan the week, Fix the dock"]);
  });

  it("orders the names: the exact one, then prefixes, then the rest", () => {
    expect(
      drawn(
        [
          conversations(item("The harbour chart")),
          agents(item("Harbour Master")),
          commands(item("Harbour")),
        ],
        "harbour",
      ),
    ).toEqual(["commands: Harbour", "agents: Harbour Master", "conversations: The harbour chart"]);
  });

  it("lists a source once: what it found beyond a name goes last, after every name", () => {
    expect(
      drawn(
        [
          conversations(item("Dock drag"), item("Plan the week", { detail: "General / dock-ui" })),
          commands(item("Toggle the dock")),
          agents(item("Researcher", { detail: "Reads about the dock" })),
        ],
        "dock",
      ),
    ).toEqual([
      "conversations: Dock drag",
      "commands: Toggle the dock",
      "agents: Researcher",
      "others: Plan the week",
    ]);
  });

  it("leaves a source whole when no other source has a name to put before its other finds", () => {
    expect(
      drawn(
        [conversations(item("Dock drag"), item("Plan the week", { detail: "General / dock-ui" }))],
        "dock",
      ),
    ).toEqual(["conversations: Dock drag, Plan the week"]);
  });

  it("takes the best of each source, not the first it lists", () => {
    const own = ["harbour in the notes", "Zoom", "Harbour"].map((t) => item(t));
    // A source with a ranking of its own (Settings) hands its rows over unsorted.
    expect(
      arrangeSections([{ id: "settings", heading: "settings", items: own }], "harbour", {
        perSource: 2,
        others: "others",
      })[0]!.items.map((i) => i.title),
    ).toEqual(["Harbour", "harbour in the notes"]);
  });
});
