/**
 * A theme of the reader's own (lib/own-theme.ts).
 *
 * - Only colours, two sizes and fonts are read; anything else in a file is left out and named.
 * - What a theme does not change is not set, so it follows the base.
 * - From any four colours whose text can be read, every text and line that follows can be too.
 * - An accent changed in one mode comes along to the other, readable there.
 * - A file carries no font file, nor the id of one, and comes back as the same theme.
 */
import { describe, expect, it } from "vitest";
import {
  changesOf,
  checkColors,
  contrast,
  exportOwnTheme,
  hexOf,
  importOwnTheme,
  ownThemeValues,
  readOwnTheme,
  readOwnThemes,
  readable,
  shownColors,
  unreadableIn,
  type BaseLook,
  type OwnTheme,
} from "../src/lib/own-theme";

const BASE: BaseLook = {
  light: {
    accent: "#232527",
    main: "#fafafa",
    sidebar: "#dfe1e5",
    text: "#232527",
    success: "#007a3a",
    info: "#2f66c4",
    danger: "#c72d06",
    attention: "#806210",
  },
  dark: {
    accent: "#f5f5f6",
    main: "#1d1e20",
    sidebar: "#141516",
    text: "#e6e7e9",
    success: "#6cc48a",
    info: "#8fb4f0",
    danger: "#f08a70",
    attention: "#dcb450",
  },
  spacing: 0.28,
  radius: 12,
  pill: true,
};
const theme = (more: Partial<OwnTheme> = {}): OwnTheme => ({
  id: "abcd1234",
  name: "Rainforest",
  base: "modern",
  light: {},
  dark: {},
  ...more,
});

describe("reading a theme", () => {
  it("leaves out what is no colour, size or font, and names it", () => {
    const read = readOwnTheme({
      ...theme(),
      css: "body{display:none}",
      light: { accent: "#1f5c45", main: "red", text: "url(//x)", constructor: "#000000" },
      dark: "all",
      radius: 21,
      spacing: "tiny",
      fonts: { latin: { name: 'x"}*{', scale: 100 }, mono: { name: "Fira Code", scale: 100 } },
    })!;
    expect(read.theme).toEqual(
      theme({ light: { accent: "#1f5c45" }, fonts: { mono: { name: "Fira Code", scale: 100 } } }),
    );
    expect(read.ignored.sort()).toEqual(
      [
        "css",
        "dark",
        "fonts.latin",
        "light.constructor",
        "light.main",
        "light.text",
        "radius",
        "spacing",
      ].sort(),
    );
  });

  it("is none without a name and a base that can be one", () => {
    for (const bad of [null, 1, "x", [], { ...theme(), name: "" }, { ...theme(), base: "a/b" }]) {
      expect(readOwnTheme(bad)).toBeNull();
    }
    expect(readOwnTheme({ ...theme(), name: "a\nb" })).toBeNull();
  });

  it("reads a list without strangers and doubles", () => {
    const list = [theme(), theme({ name: "Again" }), { no: 1 }, { ...theme(), id: "../../etc" }];
    expect(readOwnThemes(list)).toEqual([theme()]);
    expect(readOwnThemes("x")).toEqual([]);
  });

  it("takes a colour however it is typed", () => {
    expect([hexOf("#AbC"), hexOf(" 1F5C45 "), hexOf("#1f5c4"), hexOf("green")]).toEqual([
      "#aabbcc",
      "#1f5c45",
      null,
      null,
    ]);
  });
});

describe("a theme's file", () => {
  it("comes back as the same theme, without the account's font files", () => {
    const own = theme({
      light: { accent: "#1f5c45" },
      radius: 4,
      spacing: "roomy",
      fonts: { latin: { name: "Plum", file: "a".repeat(22), scale: 96 } },
    });
    const text = exportOwnTheme(own);
    expect(text).not.toContain("aaaa");
    expect(importOwnTheme(text)).toEqual({
      theme: { ...own, id: "", fonts: { latin: { name: "Plum", scale: 96 } } },
      ignored: [],
    });
  });

  it("keeps an installed font's bold face, and takes no file's id from somebody else", () => {
    const cjk = { name: "Kai", bold: "Kai Bold", scale: 100 };
    const text = exportOwnTheme(theme({ fonts: { cjk } }));
    expect(importOwnTheme(text)?.theme.fonts).toEqual({ cjk });
    const strange = JSON.parse(text) as { fonts: Record<string, object> };
    strange.fonts.latin = { name: "Plum", file: "a".repeat(22), scale: 96 };
    const read = importOwnTheme(JSON.stringify(strange));
    expect(read?.theme.fonts?.latin).toEqual({ name: "Plum", scale: 96 });
    expect(read?.ignored).toEqual(["fonts.latin.file"]);
  });

  it("is refused when it is something else", () => {
    for (const text of ["", "{", "[]", "null", "{}", JSON.stringify(theme())]) {
      expect(importOwnTheme(text)).toBeNull();
    }
  });
});

describe("the values a theme sets", () => {
  it("are none where it changes nothing", () => {
    expect(ownThemeValues(theme(), "light", BASE)).toEqual({});
    expect(changesOf(theme({ radius: 0, light: { text: "#000000" } }))).toBe(2);
  });

  it("leave the base's own surfaces under a new sidebar or text colour", () => {
    const sidebar = ownThemeValues(theme({ light: { sidebar: "#cfe0d2" } }), "light", BASE);
    expect(Object.keys(sidebar).sort()).toEqual(["--ui-fg-muted", "--ui-shell-field"]);
    const text = ownThemeValues(theme({ light: { text: "#1d3327" } }), "light", BASE);
    expect(text).toMatchObject({ "--ui-fg": "#1d3327" });
    expect(text).not.toHaveProperty("--ui-surface");
  });

  it("keep round-ended buttons until every corner is square", () => {
    expect(ownThemeValues(theme({ radius: 8 }), "light", BASE)).toMatchObject({
      "--ui-radius-md": "0.5rem",
    });
    expect(ownThemeValues(theme({ radius: 8 }), "light", BASE)).not.toHaveProperty(
      "--ui-radius-control",
    );
    expect(ownThemeValues(theme({ radius: 0 }), "light", BASE)["--ui-radius-control"]).toBe("0rem");
    const square = { ...BASE, pill: false };
    expect(ownThemeValues(theme({ radius: 8 }), "light", square)["--ui-radius-control"]).toBe(
      "0.5rem",
    );
  });

  it("carry an accent of one mode to the other, readable there", () => {
    const green = theme({ light: { accent: "#1f5c45" } });
    const dark = shownColors(green, "dark", BASE.dark);
    expect(dark.matched).toBe(true);
    expect(contrast(dark.accent, BASE.dark.main)).toBeGreaterThanOrEqual(4.5);
    expect(ownThemeValues(green, "dark", BASE)["--ui-accent"]).toBe(dark.accent);
    expect(shownColors(theme({ dark: { accent: "#1f5c45" } }), "dark", BASE.dark).accent).toBe(
      "#1f5c45",
    );
  });

  it("can be read from any four colours whose own text can", () => {
    // The same colours at every run.
    let seed = 7;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const color = () =>
      `#${Math.floor(next() * 0xffffff)
        .toString(16)
        .padStart(6, "0")}`;
    let tried = 0;
    for (let i = 0; i < 10_000; i++) {
      const colors = { accent: color(), main: color(), sidebar: color(), text: color() };
      const mode = i % 2 === 0 ? "light" : "dark";
      if (checkColors(colors).text < 4.5) continue;
      tried++;
      const v = ownThemeValues(theme({ [mode]: colors }), mode, BASE);
      const said = JSON.stringify(colors);
      for (const ground of ["--ui-canvas", "--ui-shell-field"]) {
        expect(contrast(v["--ui-fg-muted"]!, v[ground]!), said).toBeGreaterThanOrEqual(4.5);
      }
      for (const ground of ["--ui-canvas", "--ui-inset"]) {
        for (const tone of ["success", "info", "danger", "attention"]) {
          expect(contrast(v[`--ui-tone-${tone}-fg`]!, v[ground]!), said).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      }
      expect(contrast(v["--ui-accent-fg"]!, v["--ui-accent"]!), said).toBeGreaterThanOrEqual(4.3);
      expect(v["--ui-line"]).not.toBe(v["--ui-canvas"]);
    }
    expect(tried).toBeGreaterThan(200);
  });

  it("name the modes nobody could read", () => {
    expect(unreadableIn(theme({ light: { text: "#b0b4b8" } }), BASE)).toEqual(["light"]);
    expect(unreadableIn(theme({ light: { text: "#5f6367" } }), BASE)).toEqual([]);
    expect(readable("#b0b4b8", ["#ffffff"], 4.5)).not.toBe("#b0b4b8");
  });
});
