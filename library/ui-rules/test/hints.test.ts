/** What an Agent is told without asking: the hints of a load status and of a build. */
import { describe, expect, it } from "vitest";
import {
  hints as hintsFor,
  hintsAside,
  RULES,
  scan,
  scanAside,
  SWITCHES,
  type ScanFile,
} from "../src/index.js";
import { rulesFor, rulesTold } from "../src/rules/index.js";

/** Every rule told, whatever `SWITCHES` holds back for now. */
const ALL = { "*": "on" } as const;
const hints = (apps: Parameters<typeof hintsFor>[0], switches = {}) =>
  hintsFor(apps, { ...ALL, ...switches });

const css = (text: string, path = "ui/style.css"): ScanFile => ({ path, text });
const FAULTY = css(".a { color: #a13f38; font-size: 11px; }");
/** One page with every fault the rules know in a plain page, some of them many times. */
const EVERYTHING = RULES.filter((r) => r.bad.surface === "app-plain" || r.bad.surface === "app-tsx")
  .map((r, i) => ({ path: r.bad.path.replace(/([^/]+)$/, `${i}-$1`), text: r.bad.text }))
  .concat(css(Array.from({ length: 40 }, (_, i) => `.c${i} { font-size: 11px; }`).join("\n")));

describe("what an Agent is told", () => {
  it("is nothing about a clean page, or about pages the scan does not read", () => {
    expect(hints([[css(".a { color: var(--wb-ink); }")]])).toEqual([]);
    expect(hints([[{ path: "ui/logo.svg", text: "<svg/>" }]])).toEqual([]);
    expect(hints([])).toEqual([]);
  });

  it("names the file, the line and what to write, and then how to keep what is meant", () => {
    const said = hints([[FAULTY]]);
    expect(said[0]).toMatch(/^ui\/style\.css:1 — .+\[fixed-color\]/);
    expect(said.join("\n")).toContain("0.75rem");
    expect(said.at(-1)).toContain("ui-allow <rule>: <reason>");
  });

  it("counts a fault that comes 40 times in one entry, and stays as short", () => {
    const forty = css(Array.from({ length: 40 }, () => ".a { font-size: 11px; }").join("\n"));
    const said = hints([[forty]]);
    expect(said).toHaveLength(2);
    expect(said[0]).toContain("[small-text ×40]");
    expect(said.join("\n").length).toBeLessThan(500);
  });

  it("costs no more than 1,800 characters however much is wrong, in one app or in twelve", () => {
    const one = hints([EVERYTHING]);
    expect(one.length).toBeGreaterThan(3);
    expect(one.join("\n").length).toBeLessThanOrEqual(1800);
    const twelve = Array.from({ length: 12 }, (_, n) =>
      EVERYTHING.map((f) => ({ ...f, path: `workbenches/app${n}/${f.path}` })),
    );
    expect(hints(twelve).join("\n").length).toBeLessThanOrEqual(1800);
  });

  it("says a fault that several apps of a plugin share once", () => {
    const said = hints([
      [css(".a { font-size: 11px; }", "workbenches/a/ui/style.css")],
      [css(".b { font-size: 11px; }", "workbenches/b/ui/style.css")],
    ]);
    expect(said).toHaveLength(2);
    expect(said[0]).toMatch(
      /^workbenches\/a\/ui\/style\.css:1, workbenches\/b\/ui\/style\.css:1 — /,
    );
  });

  it("asks of each app what its own kind of page can use", () => {
    const tsx = [
      { path: "workbenches/b/ui/app.tsx", text: "export const A = () => <p>a</p>;" },
      css(".b { color: #a13f38; }", "workbenches/b/ui/style.css"),
    ];
    const said = hints([[css(".a { color: #a13f38; }", "workbenches/a/ui/style.css")], tsx]);
    expect(said.find((l) => l.startsWith("workbenches/a/"))).toContain("--wb-");
    expect(said.find((l) => l.startsWith("workbenches/b/"))).toContain("--ui-");
  });

  it("goes quiet about what a comment says is meant", () => {
    const kept = css("/* ui-allow fixed-color: the brand's own red */\n.a { color: #a13f38; }");
    expect(hints([[kept]])).toEqual([]);
  });
});

describe("what an Agent is told as things stand", () => {
  // Image Studio as it once was: its own palette, and a label that is gone under the pointer
  // because the app's stylesheet paints the hover of a button.
  const studio = css(
    [
      ":root { --panel: #fff; --accent: #585786; background: #f5f5f8; }",
      ".primary, .primary:hover { background: var(--accent); color: var(--panel); }",
    ].join("\n"),
  );
  const page = {
    path: "ui/index.html",
    text: '<link rel="stylesheet" href="style.css"><button class="primary">Generate</button>',
  };

  it("is the label nobody can read under the pointer, with a line to paste", () => {
    const said = hintsFor([[page, studio]]);
    expect(said[0]).toContain("[color-pair]");
    expect(said[0]).toContain("button.primary:hover:not(:disabled) {");
  });

  it("is not a page's own colours: the answers made real apps look worse", () => {
    const { findings } = scan([page, studio], { surface: "app-plain" });
    expect(findings.map((f) => f.rule)).toContain("fixed-color");
    expect(findings.map((f) => f.rule)).toContain("page-background");
    expect(hintsFor([[page, studio]]).join("\n")).not.toMatch(/fixed-color|page-background/);
  });
});

describe("a rule that is taken back", () => {
  it("names only rules there are", () => {
    const ids = RULES.map((rule) => rule.id);
    expect(Object.keys(SWITCHES).filter((id) => id !== "*" && !ids.includes(id))).toEqual([]);
  });

  it("set to report, is found for a person and never said to an Agent", () => {
    const switches = { ...ALL, "fixed-color": "report" } as const;
    const { findings } = scan([FAULTY], { surface: "app-plain", switches });
    expect(findings.map((f) => f.rule)).toContain("fixed-color");
    expect(hints([[FAULTY]], switches).join("\n")).not.toContain("fixed-color");
    expect(hints([[FAULTY]], switches).join("\n")).toContain("small-text");
    expect(rulesTold("app-plain", switches).map((r) => r.id)).not.toContain("fixed-color");
  });

  it("holds for every rule nobody has listed, until it is tried", async () => {
    const switches = { "*": "report", "small-text": "on" } as const;
    expect(rulesTold("app-plain", switches).map((r) => r.id)).toEqual(["small-text"]);
    expect(rulesFor("app-plain", switches)).toEqual(rulesFor("app-plain", ALL));
    expect(hints([[FAULTY]], { "*": "report" })).toEqual([]);
    expect(await hintsAside([FAULTY], { switches: { "*": "report" } })).toEqual([]);
  });

  it("set to off, is not run, and an exception that names it is not called useless", () => {
    const switches = { "fixed-color": "off" } as const;
    const file = css("/* ui-allow fixed-color: the brand's own red */\n.a { color: #a13f38; }");
    const { findings, unused } = scan([file], { surface: "app-plain", switches });
    expect([findings, unused]).toEqual([[], []]);
    expect(hints([[file]], switches)).toEqual([]);
    expect(rulesFor("app-plain", switches).map((r) => r.id)).not.toContain("fixed-color");
  });
});

describe("a scan between other work", () => {
  /** Enough pages for well over one slice. */
  const many = Array.from({ length: 60 }, (_, n) =>
    EVERYTHING.map((f) => ({ ...f, path: `ui/${n}/${f.path}` })),
  ).flat();

  it("finds what the scan in one go finds, and lets others have the thread meanwhile", async () => {
    let turns = 0;
    let running = true;
    const others = (async () => {
      while (running) {
        turns++;
        await new Promise((resolve) => setImmediate(resolve));
      }
    })();
    const aside = await scanAside(many, { surface: "app-plain" });
    running = false;
    await others;
    expect(aside).toEqual(scan(many, { surface: "app-plain" }));
    expect(turns).toBeGreaterThan(5);
    // Two scans of 60 files: seconds, on a machine with other work.
  }, 60_000);

  it("stops when it is no longer wanted", async () => {
    const stop = new AbortController();
    const found = hintsAside(many, { signal: stop.signal, switches: ALL });
    stop.abort();
    expect(await found).toBeNull();
    expect(await hintsAside([FAULTY], { switches: ALL })).toEqual(hints([[FAULTY]]));
  });
});
