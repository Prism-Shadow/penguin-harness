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
 *
 * Tried so far on three plain apps, in four themes, light and dark, every answer applied as written:
 * - `color-pair`: a button whose label was gone under the pointer (1.0 to 1.4:1) could be read
 *   everywhere (6.3:1 at least).
 * - `fixed-color`: stays with people. It cannot tell a colour that carries the look from one that
 *   ignores the theme: a paper slip and the covers of books turned grey, a field and the card
 *   around it became one grey, and marked text took the ink of a warning.
 * - `page-background`: stays with people. A reading app lost the paper it reads on.
 */
export type Switch = "on" | "report" | "off";

export const SWITCHES: Readonly<Partial<Record<string, Switch>>> = {
  "*": "report",
  "color-pair": "on",
};
