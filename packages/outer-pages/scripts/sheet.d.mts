export interface Compound {
  tags: string[];
  ids: string[];
  classes: string[];
}
type Lives = (compound: Compound) => boolean;

export function compileAppSheet(candidates: Iterable<string>): Promise<string>;
export function cutSheet(css: string, options: { lives: Lives; dark: "class" | "system" }): string;
export function livesIn(documents: Document[], rootStates: Record<string, string[]>): Lives;
export function livesInScripts(
  words: Set<string>,
  scripts: string,
  rootStates: Record<string, string[]>,
): Lives;
