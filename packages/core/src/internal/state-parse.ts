/**
 * The Agent State files every model context reads, parsed once per text.
 *
 * The files are read from disk again each time a context opens — that is how an edit reaches the
 * next one — while their text hardly ever changes, and parsing it costs several times what
 * reading it does.
 */
import { parse as parseYaml } from "yaml";
import { parseSkillFrontmatter } from "../plugin/skill-frontmatter.js";

/**
 * `parse`, answering from memory when it is given a text it parsed before. The text itself is
 * the key, so an answer can never belong to an earlier version of a file, whatever its
 * timestamps say. The answer is shared: a caller that may write to it takes a copy. A text that
 * does not parse throws each time. At most `limit` texts are kept, the oldest going first.
 */
export function memoizeParse<T>(
  parse: (text: string) => T,
  limit: number,
): (text: string) => Readonly<T> {
  const known = new Map<string, { parsed: T }>();
  return (text) => {
    let entry = known.get(text);
    if (entry === undefined) {
      entry = { parsed: parse(text) };
      known.set(text, entry);
      if (known.size > limit) known.delete(known.keys().next().value!);
    }
    return entry.parsed;
  };
}

/** The YAML of a `system_config.yaml`, unchecked. */
export const parseSystemConfigText = memoizeParse((text) => parseYaml(text) as unknown, 64);

/** The metadata at the head of a SKILL.md (see parseSkillFrontmatter). */
export const parseSkillText = memoizeParse(parseSkillFrontmatter, 256);
