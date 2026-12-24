import { describe, expect, it } from "vitest";
import { copyNameFor, newThemeId } from "../../../library/setting/src/web/lib/own-theme-names";
import { isOwnThemeName, themesWithoutFonts, type OwnTheme } from "../src/lib/own-theme";

const copy = (name: string, n: number) => (n === 1 ? `${name} copy` : `${name} copy ${n}`);

describe("a copy's name", () => {
  it("is the first one that is free", () => {
    expect(copyNameFor("Moss", ["Moss"], copy)).toBe("Moss copy");
    expect(copyNameFor("Moss", ["Moss", "Moss copy"], copy)).toBe("Moss copy 2");
  });

  it("stays a name a theme may have, and tells the copies apart", () => {
    const long = "m".repeat(40);
    const first = copyNameFor(long, [long], copy);
    const second = copyNameFor(long, [long, first], copy);
    expect(first).not.toBe(second);
    for (const name of [first, second]) expect(isOwnThemeName(name)).toBe(true);
  });

  it("goes with an id the server takes", () => {
    for (let i = 0; i < 50; i++) expect(newThemeId()).toMatch(/^[a-z0-9]{8}$/);
  });
});

it("a deleted font file is taken out of every theme that used it", () => {
  const theme = (fonts: OwnTheme["fonts"]): OwnTheme => ({
    id: "abcd1234",
    name: "Moss",
    base: "modern",
    light: {},
    dark: {},
    ...(fonts ? { fonts } : {}),
  });
  const gone = { name: "Plum", scale: 96, file: "a".repeat(32) };
  const kept = { name: "Fig", scale: 100 };
  expect(
    themesWithoutFonts([theme({ latin: gone, mono: kept }), theme({ cjk: gone })], [gone.file]),
  ).toEqual([theme({ mono: kept }), theme(undefined)]);
});
