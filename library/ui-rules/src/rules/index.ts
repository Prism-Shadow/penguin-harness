/** Every rule, worst first. */
import type { Rule, Surface } from "../types.js";
import { clickableBox } from "./clicks.js";
import { fixedColor } from "./color.js";
import {
  browserDialog,
  focusHidden,
  imageText,
  kitClass,
  rawControl,
  ringLine,
} from "./controls.js";
import { rawError } from "./errors.js";
import { drawnIcon, emojiIcon, letterIcon } from "./icons.js";
import { fixedWidth, pageBackground, rawLayer, windowWidth } from "./layout.js";
import { fixedDuration, reducedMotion, transitionAll } from "./motion.js";
import { colorPair } from "./pair.js";
import { hasAround } from "./search.js";
import { fixedFont, pixelText, smallText } from "./type.js";
import { warningIcon, warningWords } from "./warning.js";

export const RULES: readonly Rule[] = [
  colorPair,
  fixedColor,
  warningWords,
  warningIcon,
  browserDialog,
  rawError,
  clickableBox,
  focusHidden,
  smallText,
  fixedWidth,
  pixelText,
  rawLayer,
  pageBackground,
  rawControl,
  fixedFont,
  reducedMotion,
  imageText,
  ringLine,
  transitionAll,
  hasAround,
  kitClass,
  fixedDuration,
  windowWidth,
  emojiIcon,
  letterIcon,
  drawnIcon,
].sort((a, b) => b.weight - a.weight);

const BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

export const ruleOf = (id: string): Rule | undefined => BY_ID.get(id);

/** The rules a scan of this surface runs. */
export const rulesFor = (surface: Surface): readonly Rule[] =>
  RULES.filter((rule) => rule.surfaces.includes(surface));

export { COMPONENTS, WIDGETS } from "./controls.js";
