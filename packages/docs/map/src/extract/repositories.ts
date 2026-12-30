/** The other public repositories: which capability has a part of itself in one of them. */
import type { MapNode } from "../types";

/** The place of the repository the map is built in. */
export const THIS_REPOSITORY = "repositories/penguin-harness";

/**
 * The written wires in two parts: those to another repository (`repository:<name>`) and the
 * others, which hang from the trees of this one.
 */
export function repositoryWires(
  nodes: readonly MapNode[],
  written: ReadonlyMap<string, readonly string[]>,
  errors: string[],
): { elsewhere: Map<string, string[]>; written: Map<string, string[]> } {
  const kinds = new Map(nodes.map(({ id, kind }) => [id, kind]));
  const elsewhere = new Map<string, string[]>();
  const rest = new Map<string, string[]>();
  for (const [id, wires] of written) {
    const names = wires.flatMap((wire) => /^repository:(.+)$/.exec(wire)?.[1] ?? []);
    if (names.length > 0) elsewhere.set(id, names);
    rest.set(
      id,
      wires.filter((wire) => !wire.startsWith("repository:")),
    );
    if (names.length > 0 && kinds.get(id) !== "capability")
      errors.push(`${id}: only a capability has a wire to a repository`);
    for (const name of names)
      if (kinds.get(`repositories/${name}`) !== "repository")
        errors.push(`${id}: there is no repository ${name} on the map`);
  }
  return { elsewhere, written: rest };
}
