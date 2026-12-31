/**
 * How the palette orders what the sources found (lib/palette/palette-arrange.ts): a match in a
 * name goes before a match in the grey detail, across sources.
 */
import { describe, expect, it } from "vitest";
import {
  arrangeSections,
  type SourceRows,
  type StandingRow,
} from "../src/lib/palette/palette-arrange";
import { matchItems } from "../src/lib/palette/palette-match";
import type { PaletteItem } from "../src/lib/palette/palette-types";

const item = (title: string, more: Partial<PaletteItem> = {}): PaletteItem => ({
  id: `${title}|${more.detail ?? ""}`,
  title,
  run: () => undefined,
  ...more,
});

/** The sections as `heading: title, title`. */
function drawn(
  sources: SourceRows[],
  text: string,
  perSource = 5,
  standing: readonly StandingRow[] = [],
): string[] {
  return arrangeSections(
    sources.map((s) => ({ ...s, items: matchItems(s.items, text) })),
    text,
    { perSource, others: "others", standing },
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
});

describe("arrangeSections with rows that stand on the page", () => {
  const at = (section: string, title: string): StandingRow => ({ section, id: `${title}|` });

  it("keeps the row that stands first there, and ranks what is below it", () => {
    expect(
      drawn(
        [
          conversations(item("Fix the upload"), item("Upload")),
          agents(item("An uploader")),
          commands(item("upload-queue.ts")),
        ],
        "upload",
        5,
        [at("conversations", "Fix the upload")],
      ),
    ).toEqual([
      "conversations: Fix the upload, Upload",
      "commands: upload-queue.ts",
      "agents: An uploader",
    ]);
  });

  describe("a better find that comes late, for a source that has all its rows", () => {
    const weaker = ["Upload plan", "Fix the upload", "Upload tests", "An upload", "Upload notes"];
    const stood = weaker.map((title) => at("conversations", title));
    const rows = weaker.map((title) => item(title));

    it("comes in a section of its own when other rows stand below the last one, each time", () => {
      const sections = arrangeSections(
        [
          conversations(...rows, item("Upload b"), item("Upload")),
          agents(item("Uploader")),
          commands(item("upload.ts"), item("upload.md")),
        ],
        "upload",
        {
          perSource: 5,
          others: "others",
          standing: [
            ...stood,
            at("others", "upload.md"),
            at("agents", "Uploader"),
            at("others-later", "Upload b"),
            at("commands", "upload.ts"),
          ],
        },
      );
      expect(sections.map((s) => s.items.map((i) => i.title))).toEqual([
        weaker,
        ["upload.md"],
        ["Uploader"],
        ["Upload b"],
        ["upload.ts"],
        ["Upload"],
      ]);
      expect(new Set(sections.map((s) => s.id)).size).toBe(sections.length);
    });
  });
});
