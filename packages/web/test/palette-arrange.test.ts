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

  it("knows a page by its name, whatever its title says before it", () => {
    expect(
      drawn(
        [agents(item("Agent sandbox")), commands(item("Go to Agent", { name: "Agent" }))],
        "agent",
      ),
    ).toEqual(["commands: Go to Agent", "agents: Agent sandbox"]);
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

describe("arrangeSections with a group that is alone", () => {
  const plans = ["Plan a", "Plan b", "Plan c", "Plan d", "Plan e", "Plan f", "Plan"];
  const list = (sources: SourceRows[], room?: number, standing: readonly StandingRow[] = []) =>
    arrangeSections(sources, "plan", {
      perSource: 5,
      others: "others",
      standing,
      ...(room === undefined ? {} : { room }),
    }).map((s) => s.items.map((i) => i.title).join(", "));
  const found = conversations(...plans.map((title) => item(title)));
  const stood = plans
    .slice(0, 5)
    .map((title) => ({ section: "conversations", id: item(title).id }));

  it("gives it the room there is, the exact name first", () => {
    expect(list([found], 6)).toEqual(["Plan, Plan a, Plan b, Plan c, Plan d, Plan e"]);
    expect(list([found], 10)).toEqual(["Plan, Plan a, Plan b, Plan c, Plan d, Plan e, Plan f"]);
  });

  it("fills the room under rows that stand, the exact name first, and no more of it later", () => {
    const six = "Plan a, Plan b, Plan c, Plan d, Plan e, Plan";
    expect(list([found], 6, stood)).toEqual([six]);
    expect(list([found], 10, stood)).toEqual([`${six}, Plan f`]);
    expect(list([found], 6, [...stood, { section: "conversations", id: "Plan|" }])).toEqual([six]);
  });

  it("holds to its few rows while others may come, beside another, and in a short list", () => {
    expect(list([found])).toEqual(["Plan, Plan a, Plan b, Plan c, Plan d"]);
    expect(list([found, agents(item("Planner"))], 10)).toEqual([
      "Plan, Plan a, Plan b, Plan c, Plan d",
      "Planner",
    ]);
    expect(list([found], 2)).toEqual(["Plan, Plan a, Plan b, Plan c, Plan d"]);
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

  it("leaves a section above the lit row as it is: what else its source found goes last", () => {
    expect(
      drawn(
        [
          conversations(item("Upload plan"), item("Upload")),
          agents(item("Uploader"), item("Upload helper")),
        ],
        "upload",
        5,
        [at("conversations", "Upload plan"), at("agents", "Uploader")],
      ),
    ).toEqual(["conversations: Upload plan", "agents: Uploader, Upload helper", "others: Upload"]);
  });

  it("holds to the rows a section may list", () => {
    expect(
      drawn([conversations(item("Upload c"), item("Upload a"), item("Upload b"))], "upload", 2, [
        at("conversations", "Upload b"),
      ]),
    ).toEqual(["conversations: Upload b, Upload c"]);
  });

  describe("a better find that comes late, for a source that has all its rows", () => {
    const weaker = ["Upload plan", "Fix the upload", "Upload tests", "An upload", "Upload notes"];
    const stood = weaker.map((title) => at("conversations", title));
    const rows = weaker.map((title) => item(title));

    it("gets one row more, at the end of its group", () => {
      expect(drawn([conversations(...rows, item("Upload"))], "upload", 5, stood)).toEqual([
        `conversations: ${weaker.join(", ")}, Upload`,
      ]);
    });

    it("gets it in the last section when other rows stand below its group", () => {
      expect(
        drawn([conversations(...rows, item("Upload")), agents(item("Uploader"))], "upload", 5, [
          ...stood,
          at("agents", "Uploader"),
        ]),
      ).toEqual([`conversations: ${weaker.join(", ")}`, "agents: Uploader", "others: Upload"]);
    });

    it("gets it beside a row of the same name", () => {
      const named = ["Upload", ...weaker.slice(1)];
      const second = item("Upload", { detail: "Coder" });
      const sections = arrangeSections(
        [conversations(...named.map((title) => item(title)), second)],
        "upload",
        { perSource: 5, others: "others", standing: named.map((t) => at("conversations", t)) },
      );
      expect(sections.map((s) => s.items.map((i) => i.id))).toEqual([
        [...named.map((title) => item(title).id), second.id],
      ]);
    });

    it("comes with every other that is named exactly so, first of what comes late", () => {
      const named = ["Coder", "Writer"].map((detail) => item("Upload", { detail }));
      const found = conversations(...rows, item("Upload b"), ...named);
      const list = (standing: readonly StandingRow[], ...more: SourceRows[]) =>
        arrangeSections([found, ...more], "upload", { perSource: 5, others: "others", standing });
      const ids = (sections: ReturnType<typeof list>) =>
        sections.map((s) => s.items.map((i) => i.id));
      const above = rows.map((row) => row.id);
      const late = named.map((row) => row.id);
      expect(ids(list(stood))).toEqual([[...above, ...late]]);
      // One that came before the other brings it all the same.
      const one = { section: "conversations", id: late[1]! };
      expect(ids(list([...stood, one]))).toEqual([[...above, late[1], late[0]]]);
      const uploader = item("Uploader");
      expect(ids(list([...stood, at("agents", "Uploader")], agents(uploader)))).toEqual([
        above,
        [uploader.id],
        late,
      ]);
    });

    it("brings no other with it, now or when the list is drawn again", () => {
      const found = conversations(...rows, item("Upload b"), item("Upload"), item("Upload a"));
      const six = [`conversations: ${weaker.join(", ")}, Upload`];
      expect(drawn([found], "upload", 5, stood)).toEqual(six);
      expect(drawn([found], "upload", 5, [...stood, at("conversations", "Upload")])).toEqual(six);
    });

    it("still gets it when a lesser one had it before", () => {
      const found = conversations(...rows, item("Upload b"), item("Upload"));
      const seven = [`conversations: ${weaker.join(", ")}, Upload b, Upload`];
      const six = [...stood, at("conversations", "Upload b")];
      expect(drawn([found], "upload", 5, six)).toEqual(seven);
      expect(drawn([found], "upload", 5, [...six, at("conversations", "Upload")])).toEqual(seven);
    });

    it("brings no other with it into the last section, and a better one still comes there", () => {
      const further = [...stood, at("agents", "Uploader")];
      const sources = (...late: string[]) => [
        conversations(...rows, ...late.map((title) => item(title))),
        agents(item("Uploader")),
      ];
      const above = [`conversations: ${weaker.join(", ")}`, "agents: Uploader"];
      const one = [...further, at("others", "Upload b")];
      expect(drawn(sources("Upload b", "Upload c"), "upload", 5, further)).toEqual([
        ...above,
        "others: Upload b",
      ]);
      expect(drawn(sources("Upload b", "Upload c"), "upload", 5, one)).toEqual([
        ...above,
        "others: Upload b",
      ]);
      expect(drawn(sources("Upload b", "Upload c", "Upload"), "upload", 5, one)).toEqual([
        ...above,
        "others: Upload b, Upload",
      ]);
    });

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

    it("stays out when it is no better than the rows there", () => {
      expect(drawn([conversations(...rows, item("The upload"))], "upload", 5, stood)).toEqual([
        `conversations: ${weaker.join(", ")}`,
      ]);
    });
  });

  it("lets go of a row its source no longer finds", () => {
    expect(
      drawn([conversations(item("Upload a"))], "upload", 5, [at("conversations", "Upload gone")]),
    ).toEqual(["conversations: Upload a"]);
  });

  it("adds nothing above a lit row of a section that is no source's", () => {
    expect(
      drawn([conversations(item("One"), item("Two")), agents(item("General"))], "", 5, [
        at("conversations", "One"),
        { section: "recent-queries", id: "recent-query:harbour" },
      ]),
    ).toEqual(["conversations: One", "agents: General"]);
  });

  it("keeps the sources' order for the rest while nothing is typed", () => {
    expect(
      drawn(
        [conversations(item("One")), agents(item("General")), commands(item("Settings"))],
        "",
        5,
        [at("agents", "General")],
      ),
    ).toEqual(["agents: General", "conversations: One", "commands: Settings"]);
  });

  it("lists what a whole group gets late below the lit row, under its own heading, once each time", () => {
    const groups = (...titles: string[]): SourceRows[] => [
      {
        id: "active",
        heading: "active",
        later: "active elsewhere",
        whole: true,
        items: titles.map((t) => item(t)),
      },
      conversations(item("One"), item("Two")),
    ];
    const at = (section: string, title: string): StandingRow => ({ section, id: item(title).id });
    const lit = [at("active", "Runs"), at("conversations", "One")];
    expect(drawn(groups("Asks", "Runs"), "", 5, lit)).toEqual([
      "active: Runs",
      "conversations: One, Two",
      "active elsewhere: Asks",
    ]);
    // The highlight goes on into the late group, and yet another one comes.
    const further = [...lit, at("conversations", "Two"), at("active-later", "Asks")];
    expect(drawn(groups("Asks", "Runs", "New"), "", 5, further)).toEqual([
      "active: Runs",
      "conversations: One, Two",
      "active elsewhere: Asks, New",
    ]);
    // Or past it.
    const past = arrangeSections([...groups("Asks", "Runs", "New"), agents(item("General"))], "", {
      perSource: 5,
      others: "others",
      standing: [...further, at("agents", "General")],
    });
    expect(past.map((s) => s.heading)).toEqual([
      "active",
      "conversations",
      "active elsewhere",
      "agents",
      "active elsewhere",
    ]);
    expect(new Set(past.map((s) => s.id)).size).toBe(past.length);
  });
});
