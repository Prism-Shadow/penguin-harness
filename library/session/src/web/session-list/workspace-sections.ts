/**
 * The workspace list's sections: the quiet headings its folders sit under. With folders on more
 * than one machine the list is cut by machine (this server first), since the machine is what
 * tells two `app` folders apart; on one machine it is cut by the directory the folders live in
 * (`~/Developer`, `/srv`), the root a person keeps their projects under. The merged temporary
 * group is no one directory, so on one machine it takes a section with no heading of its own.
 *
 * A section keeps the groups in the order they came (pinned, then the manual or recency order),
 * and the sections come in the order of their first group, so the list's own order still holds
 * across the cuts.
 */

/** What a section reads off a workspace group. */
export interface SectionedGroup {
  machineId: string | null;
  fullPath: string | null;
  temp: boolean;
}

export interface WorkspaceSection<G extends SectionedGroup> {
  key: string;
  /** The heading; empty for the temporary group's section on one machine, which has none. */
  label: string;
  /** The heading's whole value when the label shortens it (a root's full path); else null. */
  title: string | null;
  groups: G[];
}

/** Whether the groups live on more than one machine, which cuts the list by machine. */
export function spansMachines(groups: readonly SectionedGroup[]): boolean {
  const first = groups[0]?.machineId ?? null;
  return groups.some((g) => g.machineId !== first);
}

/** The directory a folder lives in: its path without the last segment. */
export function parentDir(path: string): string {
  const trimmed = path.trim().replace(/[/\\]+$/, "");
  const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  if (cut < 0) return trimmed;
  if (cut === 0) return trimmed[0]!;
  // `C:\proj` lives in `C:\`, not in `C:`.
  if (/^[A-Za-z]:$/.test(trimmed.slice(0, cut))) return trimmed.slice(0, cut + 1);
  return trimmed.slice(0, cut);
}

/** A home directory's path written as `~` (`/Users/me/Developer` → `~/Developer`). */
export function homeShort(path: string): string {
  const m = /^(\/Users\/[^/]+|\/home\/[^/]+|\/root|[A-Za-z]:\\Users\\[^\\]+)(?=$|[/\\])/.exec(path);
  return m === null ? path : `~${path.slice(m[0].length)}`;
}

export function workspaceSections<G extends SectionedGroup>(
  groups: readonly G[],
  byMachine: boolean,
  machineLabel: (machineId: string | null) => string,
): WorkspaceSection<G>[] {
  const sections = new Map<string, WorkspaceSection<G>>();
  const add = (key: string, make: () => Omit<WorkspaceSection<G>, "groups">, group: G) => {
    let section = sections.get(key);
    if (section === undefined) {
      section = { ...make(), groups: [] };
      sections.set(key, section);
    }
    section.groups.push(group);
  };
  for (const group of groups) {
    if (byMachine) {
      const id = group.machineId;
      add(
        `machine:${id ?? ""}`,
        () => ({ key: `machine:${id ?? ""}`, label: machineLabel(id), title: null }),
        group,
      );
    } else if (group.temp || group.fullPath === null) {
      add("temp", () => ({ key: "temp", label: "", title: null }), group);
    } else {
      const root = parentDir(group.fullPath);
      const label = homeShort(root);
      const title = label === root ? null : root;
      add(`root:${root}`, () => ({ key: `root:${root}`, label, title }), group);
    }
  }
  const out = [...sections.values()];
  // This server's machine leads: it is where a new folder goes unless another is chosen.
  if (byMachine) {
    const local = out.findIndex((s) => s.key === "machine:");
    if (local > 0) out.unshift(...out.splice(local, 1));
  }
  return out;
}
