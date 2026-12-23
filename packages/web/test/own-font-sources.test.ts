/**
 * The fonts a reader can bring (library/setting, lib/font-sources.ts, lib/font-check.ts,
 * lib/appearance-look.ts).
 *
 * - Files of one family are one entry: its regular cut, with its bold or its every weight.
 * - The device's list is one entry to a family; the system's hidden fonts and names no style sheet
 *   can hold are left out.
 * - Installed fonts are offered only where a page can use them.
 * - A file is refused by its size, its kind and its maker's word before it is sent.
 * - A font is scaled to the theme's letters within bounds, and not for a hair.
 * - A deleted file is used by nothing, and an undo does not bring it back.
 */
import { describe, expect, it } from "vitest";
import type { StoredFont } from "@prismshadow/penguin-server/api";
import { withoutFonts } from "@prismshadow/penguin-library-setting/web/lib/appearance-look";
import { COMMON_HAN, scaleFor } from "@prismshadow/penguin-library-setting/web/lib/font-check";
import {
  canUseInstalled,
  installedFamilies,
  isFontName,
  keptFamilies,
  refusalOf,
} from "@prismshadow/penguin-library-setting/web/lib/font-sources";

const stored = (id: string, name: string, more: Partial<StoredFont> = {}): StoredFont => ({
  id,
  name,
  format: "ttf",
  weight: 400,
  italic: false,
  variable: false,
  size: 10,
  ...more,
});

describe("the account's files", () => {
  it("makes one entry of a family, with its regular and its bold cut", () => {
    const [entry, ...rest] = keptFamilies([
      stored("bold", "Plum", { weight: 700 }),
      stored("italic", "Plum", { italic: true }),
      stored("regular", "Plum"),
    ]);
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
      size: 30,
      source: { label: "Plum", name: "Plum", file: "regular", bold: "bold" },
    });
  });

  it("asks a file with every weight for no bold cut", () => {
    const [entry] = keptFamilies([stored("all", "Fig", { variable: true })]);
    expect(entry!.source).toEqual({ label: "Fig", name: "Fig", file: "all", variable: true });
  });

  it("takes the newer of two files with the same cut", () => {
    const [entry] = keptFamilies([
      stored("old", "Plum"),
      stored("old-bold", "Plum", { weight: 700 }),
      stored("new", "Plum"),
      stored("new-bold", "Plum", { weight: 700 }),
    ]);
    expect(entry!.source).toMatchObject({ file: "new", bold: "new-bold" });
    expect(entry!.files).toHaveLength(4);
  });

  it("takes a lone bold file as it is", () => {
    const [entry] = keptFamilies([stored("bold", "Pear", { weight: 700 })]);
    expect(entry!.source).toEqual({ label: "Pear", name: "Pear", file: "bold" });
  });
});

describe("the device's fonts", () => {
  const cut = (family: string, style: string) => ({
    family,
    style,
    fullName: `${family} ${style}`,
  });

  it("lists each family once, by name, without the system's hidden ones", () => {
    expect(
      installedFamilies([
        cut("Quince", "Light"),
        cut("Quince", "Regular"),
        cut("Quince", "SemiBold"),
        cut("Quince", "Bold"),
        cut("Quince", "Bold Italic"),
        cut(".Hidden", "Regular"),
        cut('Bad"Name', "Regular"),
        cut("Apple", "Book"),
      ]),
    ).toEqual([
      { label: "Apple", name: "Apple Book" },
      { label: "Quince", name: "Quince", bold: "Quince Bold" },
    ]);
  });

  it("takes only a name that can stand in a style sheet's string", () => {
    expect(["PingFang SC", "思源黑体"].every(isFontName)).toBe(true);
    for (const name of ["", " a", "a  b", 'a"b', "a\\b", "a<b", "a\nb", "x".repeat(81)]) {
      expect(isFontName(name), JSON.stringify(name)).toBe(false);
    }
  });

  it("offers them only where a page can be written in one", () => {
    const chrome = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/140.0 Safari/537.36";
    const safari = "Mozilla/5.0 (Macintosh) AppleWebKit/605.1 Version/19.0 Safari/605.1";
    const firefox = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
    expect(canUseInstalled(chrome, 0)).toBe(true);
    expect(canUseInstalled(firefox, 0)).toBe(true);
    expect(canUseInstalled(safari, 0)).toBe(false);
    expect(canUseInstalled(safari, 5)).toBe(false);
    expect(canUseInstalled("Mozilla/5.0 (Linux; Android 16) Chrome/140.0 Mobile", 5)).toBe(false);
  });
});

describe("a file before it is sent", () => {
  it("is refused when it is no font, whatever it is called", async () => {
    const svg = "<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>";
    expect(await refusalOf(new File([svg], "plum.ttf"))).toBe("not-a-font");
    expect(await refusalOf(new File([], "plum.woff2"))).toBe("not-a-font");
    const cutOff = new Uint8Array([0, 1, 0, 0, 0, 9, 0, 0]);
    expect(await refusalOf(new File([cutOff], "plum.ttf"))).toBe("not-a-font");
  });

  it("is refused over 32 MB without being read", async () => {
    const file = { size: 32 * 1024 * 1024 + 1, arrayBuffer: () => Promise.reject(new Error()) };
    expect(await refusalOf(file as unknown as File)).toBe("large");
  });
});

describe("a font's size beside the theme's", () => {
  it("is matched within 88 and 114 per cent and left alone under 3", () => {
    expect(scaleFor(50, 50)).toBe(100);
    expect(scaleFor(50, 51)).toBe(100);
    expect(scaleFor(50, 55)).toBe(110);
    expect(scaleFor(20, 55)).toBe(114);
    expect(scaleFor(90, 55)).toBe(88);
    expect(scaleFor(0, 55)).toBe(100);
  });

  it("counts each common character once", () => {
    expect(new Set(COMMON_HAN).size).toBe([...COMMON_HAN].length);
  });
});

describe("deleted files", () => {
  it("are used by nothing any more, and a lost bold cut leaves the regular one", () => {
    const look = {
      fontLatin: "own",
      fontCjk: "own",
      fontMono: "own",
      ownFonts: {
        latin: { name: "Plum", file: "plum", scale: 100 },
        cjk: { name: "Fig", file: "fig", bold: "fig-bold", scale: 100 },
        mono: { name: "Installed", scale: 100 },
      },
    } as const;
    expect(withoutFonts(look, ["plum", "fig-bold"])).toEqual({
      fontLatin: "theme",
      fontCjk: "own",
      fontMono: "own",
      ownFonts: {
        cjk: { name: "Fig", file: "fig", scale: 100 },
        mono: { name: "Installed", scale: 100 },
      },
    });
  });
});
