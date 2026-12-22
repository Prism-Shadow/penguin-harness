/**
 * The one place where a rule is taken back. A hint costs an Agent a turn and can talk it out of
 * code that was right, so a rule whose answers turn out doubtful is switched here, in one line:
 *
 * - `report`: it still runs for a person, in `ui-rules` and in this repository's own check, and
 *   no hint and no rule text ever names it to an Agent.
 * - `off`: it does not run at all, and the exceptions that name it are left in peace.
 *
 * A rule that is not listed is on.
 */
export type Switch = "report" | "off";

export const SWITCHES: Readonly<Partial<Record<string, Switch>>> = {};
