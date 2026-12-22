/**
 * What each place has to say on its own card, beyond its name and its sentence: the names of what
 * it holds or, where the map goes no deeper, where it is in the code and what it goes with.
 */
import type { MapEdge, NodeKind, NodeSummary } from "../../../../docs/map/src/types";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { CardWords } from "./words";

export interface Card {
  node: NodeSummary;
  /** The places it holds, what is planned aside. */
  holds: readonly NodeSummary[];
  code: readonly { path: string; role: NodeSummary["title"] | null }[];
  /** A capability's or a part's plugins and commands; what a scenario, plugin or command is for. */
  ties: readonly NodeSummary[];
}

export type Cards = ReadonlyMap<string, Card>;

const TIED: Partial<Record<NodeKind, readonly NodeKind[]>> = {
  capability: ["plugin", "command"],
  part: ["plugin", "command"],
  scenario: ["capability"],
  plugin: ["capability"],
  command: ["capability"],
};

/** The kinds whose cards carry an icon. */
const ICONED: readonly NodeKind[] = ["command", "package", "plugin", "repository"];

export function cardsOf(nodes: readonly NodeSummary[], edges: readonly MapEdge[]): Cards {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const holds = new Map<string, NodeSummary[]>();
  for (const node of nodes)
    if (node.parent !== null) holds.set(node.parent, [...(holds.get(node.parent) ?? []), node]);
  const ties = new Map<string, NodeSummary[]>();
  const tie = (id: string, other: string) => {
    const [a, b] = [byId.get(id), byId.get(other)];
    if (a && b && TIED[a.kind]?.includes(b.kind) && !ties.get(id)?.includes(b))
      ties.set(id, [...(ties.get(id) ?? []), b]);
  };
  for (const { from, to } of edges) {
    tie(from, to);
    tie(to, from);
  }
  // Cards side by side that all give the same reason for their one place in the code: said once
  // it says nothing, and the reader can do without it.
  const alike = (siblings: readonly NodeSummary[]) => {
    const coded = siblings.filter((node) => node.code?.length);
    const role = coded[0]?.code![0]!.role.en;
    return (
      coded.length > 2 &&
      coded.every(({ code }) => code!.length === 1 && code![0]!.role.en === role)
    );
  };
  const same = new Set([...holds].filter(([, inside]) => alike(inside)).map(([id]) => id));
  return new Map(
    nodes.map((node) => [
      node.id,
      {
        node,
        holds: (holds.get(node.id) ?? []).filter(({ status }) => status !== "planned"),
        code: placesOf(node).map(({ path, role }) => ({
          path,
          role: node.parent !== null && same.has(node.parent) ? null : role,
        })),
        ties: ties.get(node.id) ?? [],
      },
    ]),
  );
}

/** A library carries its folder's name: it has said where it is already. */
const placesOf = ({ code = [], kind }: NodeSummary) => (kind === "library" ? [] : code);

export function wordsOf({ node, holds, code, ties }: Card, locale: SiteLocale): CardWords {
  return {
    title: node.title[locale],
    sentence: node.line[locale],
    names: holds.map(({ title }) => title[locale]),
    code: code.map(({ path, role }) => ({ path, role: role && role[locale] })),
    ties: ties.map(({ title }) => title[locale]),
    badge: node.status !== "shipped",
    icon: ICONED.includes(node.kind),
  };
}
