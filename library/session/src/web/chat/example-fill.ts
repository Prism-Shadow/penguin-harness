/**
 * How a clicked draft-screen example lands in the composer.
 *
 * The click FILLS the composer and sends nothing — the user reads what arrived and presses
 * Send. Two decisions whose reasons are invisible at the call site live here beside them
 * (same split as recall-draft.ts):
 *
 * - **The example takes the whole text body.** Whatever was typed is cleared first, so the
 *   box holds the prompt and nothing else. Appending behind a draft was tried and reverted:
 *   it left the user to find and delete the leftover half themselves, and browsing the list
 *   stacked one canned prompt behind another. A click asks for *this* prompt, so that is
 *   what the box gets, and the caret parks at the top of it — a long prompt scrolled to its
 *   last line reads as broken.
 * - **A prompt with a blank to fill in arrives with that blank selected.** A template says
 *   where the user's own words go with a line such as `<Enter your idea>`; selected, the first
 *   thing typed replaces it. With the caret at the top instead, the idea lands in front of the
 *   template and the blank is sent along with it.
 * - **The example replaces the skill selection too.** Browsing examples must not carry the
 *   previous example's instructions into the next task. Only installed skills are selected;
 *   an example with no skills clears the selection.
 *
 * The prompt itself goes in verbatim. Building the `[use_skills]` block here instead would put
 * a marker block in the textarea, which is not something a user can sensibly edit — and the
 * send path would wrap it a second time.
 */
export interface ExampleFill {
  /** The composer's new body text: the example's prompt, alone. */
  text: string;
  /** The example's installed skills, without duplicates. */
  skills: string[];
  /** What to select in `text`: the prompt's blank, or the empty range at its top without one. */
  selection: { start: number; end: number };
}

/**
 * A blank: a line that is only `<words to replace>`. It holds a space or a non-ASCII character
 * and no attribute or closing slash, so a line of markup in a saved prompt is not taken for one.
 */
const BLANK_LINE = /^<(?=[^\n]*[^\x21-\x7e\n])[^<>\n/="]+>$/m;

export function buildExampleFill(args: {
  /** The example's prompt, read from the active dictionary. */
  prompt: string;
  /** Skill names the example pins. */
  exampleSkills: readonly string[];
  /** Skill names installed on the selected Agent. */
  installedSkills: readonly string[];
}): ExampleFill {
  const skills = [...new Set(args.exampleSkills)].filter((name) =>
    args.installedSkills.includes(name),
  );
  const blank = BLANK_LINE.exec(args.prompt);
  const start = blank?.index ?? 0;
  return {
    text: args.prompt,
    skills,
    selection: { start, end: start + (blank?.[0].length ?? 0) },
  };
}
