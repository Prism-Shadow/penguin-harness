import { describe, expect, it } from "vitest";
// @ts-expect-error A script of plain JavaScript, without types.
import { namedPages, report } from "../scripts/picture-names.mjs";

const IDS = ["chat", "settings", "login"];
const entry = (sha: string, message: string) =>
  `${sha}\0${message.split("\n")[0]}\0${message}\n\x01\n`;
const picture = (id: string, state: string, view = "phone", look = "dark-zh", times = 2) => ({
  id,
  view,
  look,
  state,
  ...(state === "changed" || state === "slight" ? { times, place: `${times} px at 1,2` } : {}),
});

describe("the pages a branch names", () => {
  it("are read from a line of any commit message, before or after the trailers", () => {
    const { named, one, unread } = namedPages(
      entry("aaa", "fix: one\n\nPages: chat, login\n\nCo-Authored-By: X <x@y.z>") +
        entry("bbb", "fix: two\n\npages: settings\nPages: chat and login look alike"),
      IDS,
    );
    expect([...named]).toEqual([
      ["chat", "aaa fix: one"],
      ["login", "aaa fix: one"],
      ["settings", "bbb fix: two"],
    ]);
    expect(one).toEqual(["chat", "login", "settings"]);
    expect(unread).toEqual(["bbb Pages: chat and login look alike"]);
  });

  it("are all of them with `all`, and none without such a line", () => {
    const all = namedPages(entry("aaa", "x\n\nPages: all"), IDS);
    expect([...all.named.keys()]).toEqual(IDS);
    expect(all.one).toEqual([]);
    expect(namedPages(entry("aaa", "the Pages: chat"), IDS).named.size).toBe(0);
    expect(namedPages("", IDS).named.size).toBe(0);
  });
});

describe("what the picture check says", () => {
  const none = { named: new Map(), one: [], unread: [] };

  it("is red for a changed page nobody named, with its place and the line to copy", () => {
    const { red, lines } = report({
      since: "abc",
      pictures: [
        picture("chat", "changed", "phone", "light-en", 3),
        picture("chat", "changed", "phone", "dark-zh", 9),
        picture("settings", "changed", "desktop"),
        picture("login", "same"),
      ],
      named: new Map([["settings", "aaa x"]]),
      one: ["settings"],
      unread: ["bbb Pages: chatt"],
    });
    expect(red).toBe(true);
    expect(lines).toContain("  chat  phone (light en, dark zh): 9 px at 1,2");
    expect(lines.at(-1)).toBe("Pages: chat");
    expect(lines).toContain("  bbb Pages: chatt");
    expect(lines.join("\n")).not.toMatch(/settings|login/);
  });

  it("is green for a named one, and tells who named it and which name changed nothing", () => {
    const { red, lines } = report({
      since: "abc",
      pictures: [
        picture("chat", "changed"),
        picture("settings", "same"),
        picture("login", "slight"),
      ],
      named: new Map([
        ["chat", "aaa x"],
        ["settings", "bbb y"],
      ]),
      one: ["chat", "settings"],
      unread: ["bbb Pages: chatt"],
      gone: ["old"],
    });
    expect(red).toBe(false);
    expect(lines).toContain("  chat: aaa x");
    expect(lines.slice(lines.indexOf("Named, but not changed:"))[1]).toBe("  settings");
    expect(lines.slice(lines.indexOf("Changed, but within the limits:"))[1]).toMatch(/^ {2}login/);
    expect(lines.slice(lines.indexOf("Gone:"))[1]).toBe("  old");
    expect(lines.at(-1)).toBe("  bbb Pages: chatt");
  });

  it("is one line when nothing changed", () => {
    const { red, lines } = report({ since: "abc", pictures: [picture("chat", "same")], ...none });
    expect({ red, lines }).toEqual({
      red: false,
      lines: ["Compared with abc: 1 pictures, all the same."],
    });
  });
});
