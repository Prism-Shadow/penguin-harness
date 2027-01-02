/**
 * Selection arithmetic for multi-select skill/plugin pick lists (pure, order-preserving).
 */

/** Adds the name when absent, drops it when present. */
export function toggleSkillName(selected: readonly string[], name: string): string[] {
  return selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name];
}

/** Adds every name not already selected, appended in the order given. */
export function addSkillNames(selected: readonly string[], names: readonly string[]): string[] {
  return [...selected, ...names.filter((n) => !selected.includes(n))];
}

/** Drops every named entry, leaving the rest in their existing order. */
export function removeSkillNames(selected: readonly string[], names: readonly string[]): string[] {
  return selected.filter((n) => !names.includes(n));
}
