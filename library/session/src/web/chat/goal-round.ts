/**
 * Whether a message the harness injected opens a round of a goal. A goal's rounds are the agent
 * at work on what the reader asked for, so the transcript shows them as his own Tasks and never
 * folds them into the background line (background-stretch.ts).
 *
 * Every round's message, the wrapping-up one too, names its goal file on a line of its own, since
 * the model is asked to edit it (plugins/goal/hooks/lib.mjs, `fileLines`). The text is what is
 * read, not the stop hook's record that announced the round: that record lies in the Task before,
 * which may be on a page of history that is not loaded.
 */
const GOAL_FILE_LINE = /^Goal file: .*GOAL\.json$/m;

export const isGoalRound = (text: string): boolean => GOAL_FILE_LINE.test(text);
