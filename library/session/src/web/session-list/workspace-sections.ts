/**
 * The workspace list's sections: one flat run of folders in the list's own order, cut per machine
 * only when they live on more than one (this server first, then by name, so the headings never
 * change places).
 */

/** What a section reads off a workspace group. */
export interface SectionedGroup {
  machineId: string | null;
}

export interface WorkspaceSection<G extends SectionedGroup> {
  key: string;
  /** The machine's name; null for the one section of a list on one machine. */
  machine: string | null;
  groups: G[];
}

/** Whether the groups live on more than one machine, which cuts the list by machine. */
export function spansMachines(groups: readonly SectionedGroup[]): boolean {
  const first = groups[0]?.machineId ?? null;
  return groups.some((g) => g.machineId !== first);
}

export function workspaceSections<G extends SectionedGroup>(
  groups: readonly G[],
  byMachine: boolean,
  machineLabel: (machineId: string | null) => string,
): WorkspaceSection<G>[] {
  if (!byMachine) return [{ key: "all", machine: null, groups: [...groups] }];
  const sections = new Map<string, WorkspaceSection<G>>();
  for (const group of groups) {
    const key = `machine:${group.machineId ?? ""}`;
    let section = sections.get(key);
    if (section === undefined) {
      section = { key, machine: machineLabel(group.machineId), groups: [] };
      sections.set(key, section);
    }
    section.groups.push(group);
  }
  const local = sections.get("machine:");
  const others = [...sections.values()]
    .filter((s) => s !== local)
    .sort((a, b) => (a.machine ?? "").localeCompare(b.machine ?? ""));
  return local === undefined ? others : [local, ...others];
}
