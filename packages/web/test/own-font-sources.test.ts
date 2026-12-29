/**
 * The fonts a reader can bring (library/setting, lib/font-sources.ts, lib/appearance-look.ts).
 *
 * - Files of one family are one entry: its regular cut, with its bold.
 * - A name no style sheet's string can hold is no font's name.
 * - A file is refused by its size and its kind before it is sent.
 * - A deleted file is used by nothing.
 */
import { describe, expect, it } from "vitest";
import type { StoredFont } from "@prismshadow/penguin-server/api";
import { withoutFonts } from "@prismshadow/penguin-library-setting/web/lib/appearance-look";
import {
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
});

describe("the device's fonts", () => {
  it("takes only a name that can stand in a style sheet's string", () => {
    expect(["PingFang SC", "思源黑体"].every(isFontName)).toBe(true);
    for (const name of ["", " a", "a  b", 'a"b', "a\\b", "a<b", "a\nb", "x".repeat(81)]) {
      expect(isFontName(name), JSON.stringify(name)).toBe(false);
    }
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
