/**
 * What a diagram's source may not carry. The app sets the look and a diagram holds no link, and
 * `securityLevel: "strict"` alone does not see to the first: an init directive or a frontmatter
 * key such as `config` still puts CSS of the author's into the drawing. Everything else that is
 * wrong with a source is Mermaid's to say.
 */
const REFUSED: ReadonlyArray<[pattern: RegExp, what: string]> = [
  [/%%\{/, "an init directive"],
  [/^\s*click\s/im, "a click binding"],
  [/^\s*link\s+\S+\s+"/m, "a link binding"],
  [/^\s*callback\s/im, "a callback binding"],
  [/\bhref\s*[="]/i, "an href"],
  [/javascript:/i, "a javascript: URL"],
  [/<script/i, "a script tag"],
];

/** Why this source is not handed to Mermaid, or undefined when it may be. */
export function mermaidRefusal(source: string): string | undefined {
  const frontmatter = /^\s*---[^\S\n]*\n(.*?)(?:\n\s*---|$)/s.exec(source)?.[1] ?? "";
  if (frontmatter.split("\n").some((line) => !/^\s*(?:title\s*:.*)?$/.test(line))) {
    return "Only a title may stand before the diagram.";
  }
  const found = REFUSED.find(([pattern]) => pattern.test(source));
  return found && `A diagram cannot carry ${found[1]}.`;
}
