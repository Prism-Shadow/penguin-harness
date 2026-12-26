/**
 * The workspace list's sections (workspace-sections.ts):
 *
 * - On one machine the list is one section, every folder in the list's own order (pinned or
 *   recent first, the temporary folders where the list put them), under no machine name: no
 *   per-directory heading, whatever directories the folders live in.
 * - Folders on several machines are cut by machine, this server first and the others by name,
 *   each keeping the list's order within it; a remote folder rising to the top of the list
 *   (pinned, or a new chat) never reorders the headings.
 */
import { describe, expect, it } from "vitest";
import {
  spansMachines,
  workspaceSections,
} from "@prismshadow/penguin-library-session/web/session-list/workspace-sections";

const g = (key: string, machineId: string | null = null) => ({ key, machineId });
const label = (id: string | null) => id ?? "This machine";

describe("workspaceSections", () => {
  it("keeps one machine's folders in one section, in the list's order, with no heading name", () => {
    const groups = [g("/srv/app"), g("~/Developer/a"), g("~/notes"), g("/private/tmp"), g("temp")];
    expect(spansMachines(groups)).toBe(false);
    const sections = workspaceSections(groups, false, label);
    expect(sections).toHaveLength(1);
    expect(sections[0]!.machine).toBeNull();
    expect(sections[0]!.groups.map((x) => x.key)).toEqual([
      "/srv/app",
      "~/Developer/a",
      "~/notes",
      "/private/tmp",
      "temp",
    ]);
  });

  it("is one section on one remote machine too", () => {
    const groups = [g("/a", "box"), g("/b", "box")];
    expect(spansMachines(groups)).toBe(false);
    expect(workspaceSections(groups, false, label)).toHaveLength(1);
  });

  it("cuts folders on several machines by machine, this server first, the others by name", () => {
    const groups = [g("/a", "zeta"), g("/b"), g("temp", "zeta"), g("/c", "alpha"), g("/d")];
    expect(spansMachines(groups)).toBe(true);
    const sections = workspaceSections(groups, true, label);
    expect(sections.map((s) => [s.machine, s.groups.map((x) => x.key)])).toEqual([
      ["This machine", ["/b", "/d"]],
      ["alpha", ["/c"]],
      ["zeta", ["/a", "temp"]],
    ]);
  });
});
