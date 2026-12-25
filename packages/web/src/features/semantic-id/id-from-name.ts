/**
 * An id made from a name, here and at once: its letters and digits as they are, Chinese by its
 * pinyin initials, joined by underscores ("科研 Papers" → "ky_papers"). A name that leaves nothing
 * to go by gets a neutral one ("agent_3f2a"). An id already taken gets a number behind it.
 */
import type { SemanticIdKind } from "@prismshadow/penguin-server/api";
import { pinyinInitial } from "../../lib/pinyin";

/** The server's kinds, and a model provider, whose id is made here alone. */
type NamedKind = SemanticIdKind | "provider";

/** What the ids of a kind start with, as the server's own proposals do; and its neutral word. */
const KINDS: Partial<Record<NamedKind, { start: string; neutral: string }>> = {
  org: { start: "co_", neutral: "co" },
  channel: { start: "ch_", neutral: "ch" },
};

/** Leaves room for a number, and for the longest username in front of a member's Project id. */
const LONGEST = 28;

export function idFromName(
  name: string,
  kind: NamedKind,
  /** Four hex digits of the dialog's own, for the neutral id. */
  tail: string,
  taken: readonly string[],
): string {
  const { start, neutral } = KINDS[kind] ?? { start: "", neutral: kind };
  const words = [...name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")]
    .map(pinyinInitial)
    .join("")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const said =
    words === ""
      ? `${neutral}_${tail}`
      : /^[a-z]./.test(start + words)
        ? start + words
        : `${neutral}_${words}`;
  const base = said.slice(0, LONGEST).replace(/_+$/, "");
  let id = base;
  for (let n = 2; taken.includes(id); n++) id = `${base}_${n}`;
  return id;
}
