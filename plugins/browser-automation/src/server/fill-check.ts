/**
 * Verified fill: after typing, the field is read back and compared with what was typed, so a
 * field that refused the text, or a page that reformatted it, is reported rather than taken on
 * trust. Pure; actions.ts reads the field (page-scripts/actionability.ts `fieldValueScript`).
 */

export type FillMatch = "exact" | "changed" | "unchanged";

/** The longest field value a result carries. */
export const MAX_REPORTED_VALUE = 200;

/** Spaces as a person reads them: no-break spaces as spaces, runs collapsed, ends trimmed. */
const normalize = (text: string): string => text.replace(/ /g, " ").replace(/\s+/g, " ").trim();

/**
 * How the field's value after typing compares with the text. `replaced`: the field's content was
 * selected first, so it should now be the text; otherwise the text went in where the caret was,
 * and the field should end with it. `unchanged` when typing changed nothing at all.
 */
export function checkFill(opts: {
  text: string;
  before: string | undefined;
  after: string;
  replaced: boolean;
}): FillMatch {
  const text = normalize(opts.text);
  const after = normalize(opts.after);
  if (opts.replaced ? after === text : after.endsWith(text)) return "exact";
  if (opts.before !== undefined && normalize(opts.before) === after && text !== "") {
    return "unchanged";
  }
  return "changed";
}

/** A field's value as a result reports it: cut to {@link MAX_REPORTED_VALUE} characters. */
export function reportedValue(value: string): string {
  return value.length > MAX_REPORTED_VALUE ? `${value.slice(0, MAX_REPORTED_VALUE)}…` : value;
}
