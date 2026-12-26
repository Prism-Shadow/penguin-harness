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
  mix,
  importOwnTheme,
  ownThemeValues,
  readOwnTheme,
  readOwnThemes,
  readable,
  shownColors,
  unreadableIn,
  withReadableText,
  type BaseLook,
  type OwnTheme,
} from "../src/lib/own-theme";

const BASE: BaseLook = {
  light: {
    accent: "#232527",
    main: "#ffffff",
    sidebar: "#efefef",
    text: "#232527",
    success: "#007a3a",
    info: "#2f66c4",
    danger: "#c72d06",
    attention: "#806210",
    card: "#ffffff",
    code: "#f1f2f4",
    mark: "#dc9a1e",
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
    card: "#232527",
    code: "#1b1c1e",
    mark: "#ebc247",
  },
  spacing: 0.28,
  radius: 12,
  pill: true,
  material: true,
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
    expect(Object.keys(sidebar).sort()).toEqual([
      "--ui-fg-muted",
      "--ui-shell-field",
      "--ui-shell-nav-vibrant",
    ]);
    const text = ownThemeValues(theme({ light: { text: "#1d3327" } }), "light", BASE);
    expect(text).toMatchObject({ "--ui-fg": "#1d3327" });
    expect(text).not.toHaveProperty("--ui-surface");
  });

  it("lay a chosen sidebar colour itself over the macOS material, where the base lets it through", () => {
    const tint = (mode: "light" | "dark", colors: object, base = BASE) =>
      ownThemeValues(theme({ [mode]: colors }), mode, base)["--ui-shell-nav-vibrant"];
    // What macOS paints behind the window over a white and a black desktop, measured
    // (packages/theme-pack/test/contrast.test.ts): the least and the most a colour can be lost in.
    const behind = { light: ["#e5e4e3", "#cbcaca"], dark: ["#555453", "#282727"] };
    const channels = (hex: string) =>
      [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    const over = (see: string, below: string) => {
      const alpha = Number.parseInt(see.slice(7), 16) / 255;
      const [top, ground] = [channels(see), channels(below)];
      return `#${top
        .map((c, i) => Math.round(c * alpha + ground[i]! * (1 - alpha)))
        .map((c) => c.toString(16).padStart(2, "0"))
        .join("")}`;
    };
    const spread = (hex: string) => Math.max(...channels(hex)) - Math.min(...channels(hex));
    // Blue, pink and green stay blue, pink and green: 45% of their own colour, less the material's.
    for (const sidebar of ["#b9d3f5", "#f5c2d0", "#cfe0d2"]) {
      for (const ground of behind.light) {
        const column = over(tint("light", { sidebar })!, ground);
        expect(spread(column), `${sidebar} over ${ground}`).toBeGreaterThanOrEqual(
          0.45 * spread(sidebar) - 2,
        );
      }
    }
    // Wine in dark: quiet text reads no worse than over half of the colour.
    const sidebar = "#3a1526";
    const wine = ownThemeValues(theme({ dark: { sidebar } }), "dark", BASE);
    // Over the material it is a step nearer the text (`--ui-shell-fg-muted-vibrant`).
    const quiet = over(`${wine["--ui-fg-muted"]!}de`, BASE.dark.text);
    for (const ground of behind.dark) {
      const column = over(wine["--ui-shell-nav-vibrant"]!, ground);
      const half = over(`${sidebar}80`, ground);
      expect(contrast(quiet, column)).toBeGreaterThanOrEqual(contrast(quiet, half));
      expect(contrast(quiet, column)).toBeGreaterThanOrEqual(4.5);
    }
    // Without a sidebar colour the base's own tint stays, and an opaque base stays opaque.
    expect(tint("light", { main: "#fff4f7" })).toBeUndefined();
    expect(tint("light", { sidebar: "#b9d3f5" }, { ...BASE, material: false })).toBeUndefined();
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
    for (let i = 0; i < 12_000; i++) {
      const colors = { accent: color(), main: color(), sidebar: color(), text: color() };
      const mode = i % 2 === 0 ? "light" : "dark";
      if (checkColors(theme({ [mode]: colors }), mode, BASE[mode]).text < 4.5) continue;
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

  it("keep an approval card readable, whatever the base paints, or are not saved", () => {
    let seed = 11;
    const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const color = () =>
      `#${Math.floor(next() * 0xffffff)
        .toString(16)
        .padStart(6, "0")}`;
    let [tried, mended] = [0, 0];
    for (let i = 0; i < 500; i++) {
      const mode = i % 2 === 0 ? "light" : "dark";
      // Every other base is an imported theme that nobody looked at.
      const strange = Object.fromEntries(Object.keys(BASE.light).map((key) => [key, color()]));
      const colors = i % 4 < 2 ? BASE[mode] : (strange as unknown as BaseLook["light"]);
      const base = { ...BASE, [mode]: colors };
      const some = (["accent", "main", "sidebar", "text"] as const).filter(() => next() < 0.5);
      const drawn = theme({ [mode]: Object.fromEntries(some.map((key) => [key, color()])) });
      const own = unreadableIn(drawn, base).includes(mode)
        ? withReadableText(drawn, mode, colors)
        : drawn;
      if (own !== drawn) mended++;
      const said = JSON.stringify({ mode, colors, drawn, own });
      expect(unreadableIn(own, base), said).toEqual([]);

      // As the kit's theme-pack.css and Confirmation take them from the tokens.
      const v = ownThemeValues(own, mode, base);
      if (v["--ui-accent"] !== undefined) {
        expect(contrast(v["--ui-accent-fg"]!, v["--ui-accent"]!), said).toBeGreaterThanOrEqual(4.3);
      }
      if (!(["main", "sidebar", "text"] as const).some((key) => own[mode][key] !== undefined)) {
        // The card is the base's own.
        for (const token of ["--ui-fg", "--ui-surface", "--ui-code-bg"]) {
          expect(v[token], said).toBeUndefined();
        }
        continue;
      }
      tried++;
      const text = v["--ui-fg"] ?? colors.text;
      const card = v["--ui-surface"] ?? colors.card;
      const code = v["--ui-code-bg"] ?? colors.code;
      const main = v["--ui-shell-main-bg"] ?? colors.main;
      const accent = v["--ui-accent"] ?? colors.accent;
      const line = v["--ui-line-emphasis"];
      const grounds = {
        title: card,
        command: code,
        "deny, light": main,
        "deny under the pointer, light": mix(card, accent, 0.16),
        ...(line && {
          "deny, dark": mix(card, line, 0.3),
          "deny under the pointer, dark": mix(card, line, 0.5),
        }),
      };
      for (const [what, ground] of Object.entries(grounds)) {
        expect(contrast(text, ground), `${what} ${said}`).toBeGreaterThanOrEqual(3);
      }
      // Quiet text, as in the approval's description, is no harder to read than the text itself.
      const quietOn = [main, v["--ui-shell-field"] ?? colors.sidebar, card, code];
      const reads = (ink: string) => Math.min(...quietOn.map((ground) => contrast(ink, ground)));
      expect(reads(v["--ui-fg-muted"]!), `quiet ${said}`).toBeGreaterThanOrEqual(
        Math.min(3, reads(text)),
      );
      const mark = v["--ui-tone-attention-emphasis"];
      if (mark === undefined) continue;
      expect(contrast(mark, card), `sign ${said}`).toBeGreaterThanOrEqual(3);
      expect(contrast(v["--ui-tone-attention-emphasis-fg"]!, mark), said).toBeGreaterThan(4.3);
      const hiddenSign = contrast(mix(text, mark, 0.45), mix(code, mark, 0.12));
      expect(hiddenSign, `hidden character ${said}`).toBeGreaterThanOrEqual(2.5);
    }
    expect(tried).toBeGreaterThan(250);
    expect(mended).toBeGreaterThan(40);
  });

  it("are the text's own colour for quiet text that nothing quieter suits", () => {
    const colors = { sidebar: "#082825", text: "#378b5c" };
    const v = ownThemeValues(theme({ light: colors }), "light", BASE);
    expect(contrast(v["--ui-fg-muted"]!, colors.sidebar)).toBeGreaterThanOrEqual(3);
  });

  it("are adjusted at one press as far as they can be", () => {
    const dark = theme({ light: { sidebar: "#1f2937" } });
    const mended = withReadableText(dark, "light", BASE.light);
    expect(checkColors(mended, "light", BASE.light).text).toBeGreaterThanOrEqual(4.5);
    expect(withReadableText(mended, "light", BASE.light)).toBe(mended);
  });

  it("name the modes nobody could read", () => {
    expect(unreadableIn(theme({ light: { text: "#b0b4b8" } }), BASE)).toEqual(["light"]);
    expect(unreadableIn(theme({ light: { text: "#5f6367" } }), BASE)).toEqual([]);
    expect(readable("#b0b4b8", ["#ffffff"], 4.5)).not.toBe("#b0b4b8");
  });
});
