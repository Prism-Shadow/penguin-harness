/** What a feature consists of, as the table of part 3 writes it. */
import type { Footprint, Reader, SkillSize } from "../../../../docs/map/src/types";
import type { Wiring } from "./wiring";

export const READERS: readonly Reader[] = ["person", "agent", "developer"];

/** `7480` as `7.5K`: characters, where their order of magnitude is what one wants to know. */
export function short(value: number): string {
  if (value < 1000) return String(value);
  const digits = value < 99_950 ? 1 : 0;
  return `${(value / 1000).toFixed(digits).replace(/\.0$/, "")}K`;
}

/** What the Skills put into the context once each is used; the files beside them are not read yet. */
export const inContext = (skills: readonly SkillSize[]): number =>
  skills.reduce((sum, { always, used }) => sum + always + used, 0);

/** How many features have nothing written for a reader. */
export function missingFor(prints: readonly Footprint[]): Record<Reader, number> {
  const count = (reader: Reader) =>
    prints.filter(({ documents }) => documents[reader].length === 0).length;
  return { person: count("person"), agent: count("agent"), developer: count("developer") };
}

export interface CommandGroup {
  /** The words the commands share: `config model`. */
  name: string;
  /** What each has behind them; none when the name is the one command itself. */
  rest: string[];
}

/** So many commands stand behind one name; more are split by the word that follows it. */
const TOGETHER = 8;

/** Commands that begin with the same words stand on one line: `config model`: `add`, `list`. */
export function commandGroups(commands: readonly string[]): CommandGroup[] {
  const byWord = (all: readonly string[][], at: number) => {
    const groups = new Map<string, string[][]>();
    for (const words of all) {
      const word = words[at] ?? "";
      groups.set(word, [...(groups.get(word) ?? []), words]);
    }
    return [...groups.values()];
  };
  const lines = (all: readonly string[][]): CommandGroup[] => {
    const first = all[0]!;
    if (all.length === 1) return [{ name: first.join(" "), rest: [] }];
    // A command may be the beginning of others (`agent`, `agent add`): it keeps its own word.
    const most = Math.max(1, Math.min(...all.map((words) => words.length)) - 1);
    let shared = 1;
    while (shared < most && all.every((words) => words[shared] === first[shared])) shared += 1;
    const next = all.length > TOGETHER ? byWord(all, shared) : [];
    const own = next.length > 1 ? next.filter((group) => group.length === 1).flat() : [...all];
    const rest = own.map((words) => words.slice(shared).join(" ")).filter(Boolean);
    return [
      ...(own.length > 0 ? [{ name: first.slice(0, shared).join(" "), rest }] : []),
      ...(next.length > 1 ? next.filter((group) => group.length > 1).flatMap(lines) : []),
    ];
  };
  return byWord(
    commands.map((command) => command.split(" ")),
    0,
  ).flatMap(lines);
}

/** Where an entry of a tree lies, from the root of the tree. */
export function pathOf(id: string, wiring: Wiring): string {
  return [...wiring.above(id)]
    .reverse()
    .concat(id)
    .map((at) => wiring.entries.get(at)?.name ?? at)
    .join("");
}
