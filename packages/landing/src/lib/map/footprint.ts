/** What a component consists of, as its row of the table writes it. */
import type { Wiring } from "./wiring";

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
