/**
 * A theme of the reader's own (lib/own-theme.ts).
 *
 * - Only colours, two sizes and fonts are read; anything else in a file is left out and named.
 * - A file carries no font file's id, and comes back as the same theme.
 * - From any four colours whose text can be read, every text and line that follows can be too; the
 *   approval card as well, whatever the base paints, or the theme is not saved.
 */
import { describe, expect, it } from "vitest";
import {
  checkColors,
  contrast,
  exportOwnTheme,
  mix,
  importOwnTheme,
  ownThemeValues,
  readOwnTheme,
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
});
