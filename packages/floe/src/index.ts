/**
 * `@prismshadow/floe`: the language of the native UI blocks a reply carries. Pure TypeScript with
 * no dependencies, safe to bundle into the browser. A renderer needs `createFloeParser`,
 * `createScope`, `resolveProps` and `markdownOf`; a surface that draws nothing needs `toFallback`.
 * Where a conversation is shown, both read its replies through `Reported`.
 */
export type * from "./types.js";
export { FLOE_NAMES, isFloeName } from "./catalog.js";
export { checkFloe, formatIssues, type FloeReport } from "./check.js";
export { evaluate, type Evaluated } from "./evaluate.js";
export {
  betterOnly,
  evolutionCheckResult,
  evolutionPart,
  evolutionSentence,
  evolutionTotal,
  evolutionVersions,
  judgedBlind,
  whyNotSaved,
  type FloeCheckResult,
} from "./evolution.js";
export { elementFallback, hasFloe, toFallback, type FallbackOptions } from "./fallback.js";
export { formText, missingAnswers, readAnswers } from "./form.js";
export { formatChange, formatFigure } from "./format.js";
export { detectLang } from "./lang.js";
export { createFloeParser, parseFloe, type FloeParser } from "./parser.js";
export { markdownOf, resolveProps } from "./props.js";
export { Reported, reportedIn, TurnReader, type TurnInput } from "./reported.js";
export { FallbackStream } from "./stream.js";
export { createScope } from "./scope.js";
