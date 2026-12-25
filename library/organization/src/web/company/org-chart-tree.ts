/**
 * The org chart's tree (pure, unit tested): the reporting line rooted at the CEO. How it is laid
 * out is the kit's (OrgChart).
 *
 * Employees whose reporting line never reaches the CEO — the manager left, or the line loops —
 * are not dropped: they are listed apart, so the page can show them under the tree and offer the
 * reporting-line fix.
 */
import type { OrgChartNode } from "@prismshadow/penguin-kit";

export interface ChartTreeNode {
  id: string;
  parentId: string | null;
  depth: number;
}

/**
 * The tree in DFS preorder from the CEO (children in the chart's own order), plus the
 * employees whose reporting chain never reaches the CEO — a cycle, or a manager that left
 * the chart — listed apart. A missing CEO leaves everyone detached rather than inventing a
 * root.
 */
export function buildChartTree(
  employees: ReadonlyArray<{ agentId: string; reportsTo: string | null }>,
  ceoAgentId: string,
): { nodes: ChartTreeNode[]; detached: string[] } {
  const childrenOf = new Map<string, string[]>();
  for (const e of employees) {
    if (e.reportsTo === null || e.agentId === ceoAgentId) continue;
    const list = childrenOf.get(e.reportsTo);
    if (list) list.push(e.agentId);
    else childrenOf.set(e.reportsTo, [e.agentId]);
  }
  const nodes: ChartTreeNode[] = [];
  const seen = new Set<string>();
  const hasCeo = employees.some((e) => e.agentId === ceoAgentId);
  const walk = (id: string, parentId: string | null, depth: number): void => {
    if (seen.has(id)) return;
    seen.add(id);
    nodes.push({ id, parentId, depth });
    for (const child of childrenOf.get(id) ?? []) walk(child, id, depth + 1);
  };
  if (hasCeo) walk(ceoAgentId, null, 0);
  const detached = employees.map((e) => e.agentId).filter((id) => !seen.has(id));
  return { nodes, detached };
}

/** Every employee in `rootId`'s subtree, itself included — the ids a reporting-line change must not pick as the new manager. */
export function subtreeIds(
  employees: ReadonlyArray<{ agentId: string; reportsTo: string | null }>,
  rootId: string,
): Set<string> {
  const out = new Set<string>([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of employees) {
      if (e.reportsTo !== null && out.has(e.reportsTo) && !out.has(e.agentId)) {
        out.add(e.agentId);
        grew = true;
      }
    }
  }
  return out;
}

/** Managers an employee may be moved under: anyone outside its own subtree (a report cannot manage its manager's manager's… self). */
export function managerCandidates<T extends { agentId: string; reportsTo: string | null }>(
  employees: readonly T[],
  agentId: string,
): T[] {
  const excluded = subtreeIds(employees, agentId);
  return employees.filter((e) => !excluded.has(e.agentId));
}

/** The preorder list as the nested boxes the kit's OrgChart draws. */
export function chartNodes(nodes: readonly ChartTreeNode[]): OrgChartNode[] {
  const boxes = new Map<string, { id: string; children: OrgChartNode[] }>();
  const roots: OrgChartNode[] = [];
  for (const { id, parentId } of nodes) {
    const box = { id, children: [] };
    boxes.set(id, box);
    if (parentId === null) roots.push(box);
    else boxes.get(parentId)!.children.push(box);
  }
  return roots;
}
