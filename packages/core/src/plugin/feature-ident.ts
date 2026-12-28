export const IDENT_PATTERN = /^[a-z][a-z0-9-]{0,63}$/;
export const RESERVED_WORDS: ReadonlySet<string> = new Set(["and", "or", "not", "true", "false"]);

/** Whether `name` is a valid PRFC-0027 additive/config feature identifier. */
export function isValidFeatureIdent(name: string): boolean {
  return IDENT_PATTERN.test(name) && !RESERVED_WORDS.has(name);
}
