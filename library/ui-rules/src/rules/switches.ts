/**
 * Which rules an Agent hears of. A hint costs an Agent a turn and can talk it out of code that was
 * right, so a rule's answers are first applied to real apps, and looked at, before it is told.
 *
 * - `on`: tried; hints name it.
 * - `report`: it runs for a person, in `ui-rules` and in this repository's own check, and no hint
 *   ever names it to an Agent.
 * - `off`: it does not run at all, and the exceptions that name it are left in peace.
 *
 * `*` stands for every rule that is not listed.
 */
export type Switch = "on" | "report" | "off";

export const SWITCHES: Readonly<Partial<Record<string, Switch>>> = {
  "*": "report",
};
