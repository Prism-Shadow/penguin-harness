/**
 * The workspace list's sections (workspace-sections.ts): by machine when the folders span more
 * than one, this server first; else by the directory the folders live in, written from `~`, with
 * the temporary folders in a section with no heading. The list's order holds across the cuts.
 */
import { describe, expect, it } from "vitest";
import {
  homeShort,
  parentDir,
  spansMachines,
  workspaceSections,
} from "@prismshadow/penguin-library-session/web/session-list/workspace-sections";

const g = (fullPath: string | null, machineId: string | null = null) => ({
  key: `${machineId ?? ""}|${fullPath ?? "temp"}`,
  fullPath,
  machineId,
  temp: fullPath === null,
});
const label = (id: string | null) => id ?? "This machine";

describe("parentDir and homeShort", () => {
  it("cuts the last segment, keeping a root", () => {
    expect(parentDir("/Users/me/Developer/app")).toBe("/Users/me/Developer");
    expect(parentDir("/srv/app/")).toBe("/srv");
    expect(parentDir("/app")).toBe("/");
    expect(parentDir("C:\\proj")).toBe("C:\\");
    expect(parentDir("D:\\work\\proj")).toBe("D:\\work");
  });
  it("writes a home directory as ~", () => {
    expect(homeShort("/Users/me/Developer")).toBe("~/Developer");
    expect(homeShort("/home/me")).toBe("~");
    expect(homeShort("/Users/meadow-not-home")).toBe("~");
    expect(homeShort("/srv")).toBe("/srv");
    expect(homeShort("C:\\Users\\me\\code")).toBe("~\\code");
  });
});

describe("workspaceSections", () => {
  it("cuts one machine's folders by the directory they live in, in the list's order", () => {
    const groups = [g("/Users/me/Developer/a"), g("/srv/b"), g("/Users/me/Developer/c"), g(null)];
    expect(spansMachines(groups)).toBe(false);
    const sections = workspaceSections(groups, false, label);
    expect(sections.map((s) => [s.label, s.title, s.groups.map((x) => x.fullPath)])).toEqual([
      ["~/Developer", "/Users/me/Developer", ["/Users/me/Developer/a", "/Users/me/Developer/c"]],
      ["/srv", null, ["/srv/b"]],
      ["", null, [null]],
    ]);
  });

  it("cuts folders on several machines by machine, this server first", () => {
    const groups = [g("/a", "box"), g("/b"), g(null, "box"), g("/c")];
    expect(spansMachines(groups)).toBe(true);
    const sections = workspaceSections(groups, true, label);
    expect(sections.map((s) => [s.label, s.groups.map((x) => x.key)])).toEqual([
      ["This machine", ["|/b", "|/c"]],
      ["box", ["box|/a", "box|temp"]],
    ]);
  });
});
