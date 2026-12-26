/**
 * Contributed Settings sections stability (N4):
 * - Given a set of contributed Settings sections whose visibility has not changed,
 *   when `shownSections()` is called on consecutive renders,
 *   then it returns the exact same array reference so SettingsDialog rail memos hit.
 * - Given a new set of contributed sections is registered,
 *   when `shownSections()` is called again,
 *   then it returns a new array reflecting the updated list.
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  setContributedSections,
  shownSections,
  type ContributedSection,
} from "../contributed-sections";

function makeSection(key: string): ContributedSection {
  return {
    from: "test-module",
    data: {
      key,
      icon: "gear",
      group: "personal",
      visibility: "everyone",
      order: 100,
    } as ContributedSection["data"],
    code: { label: () => key, Body: () => null },
  };
}

afterEach(() => {
  setContributedSections([]);
});

describe("shownSections referential stability", () => {
  it("returns the same array reference across calls when the visible sections have not changed", () => {
    setContributedSections([makeSection("alpha"), makeSection("beta")]);
    const first = shownSections();
    const second = shownSections();
    expect(first.map((s) => s.data.key)).toEqual(["alpha", "beta"]);
    expect(second).toBe(first);

    setContributedSections([makeSection("alpha")]);
    const third = shownSections();
    expect(third).not.toBe(first);
    expect(third.map((s) => s.data.key)).toEqual(["alpha"]);
    expect(shownSections()).toBe(third);
  });
});
