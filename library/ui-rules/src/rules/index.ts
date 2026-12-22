/** Every rule, worst first. */
import type { Rule, Surface } from "../types.js";
import { clickableBox } from "./clicks.js";
import { colorPair, fixedColor } from "./color.js";
import { browserDialog, focusHidden, imageText, kitClass, rawControl } from "./controls.js";
import { rawError } from "./errors.js";
import { drawnIcon, emojiIcon, letterIcon } from "./icons.js";
import { fixedWidth, pageBackground, rawLayer, windowWidth } from "./layout.js";
import { fixedDuration, reducedMotion, transitionAll } from "./motion.js";
import { SWITCHES, type Switch } from "./switches.js";
import { fixedFont, pixelText, smallText } from "./type.js";

export const RULES: readonly Rule[] = [
  colorPair,
  fixedColor,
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
  transitionAll,
  kitClass,
  fixedDuration,
  windowWidth,
  emojiIcon,
  letterIcon,
  drawnIcon,
].sort((a, b) => b.weight - a.weight);

const BY_ID = new Map(RULES.map((rule) => [rule.id, rule]));

export const ruleOf = (id: string): Rule | undefined => BY_ID.get(id);

export type Switches = Readonly<Partial<Record<string, Switch>>>;

const stateOf = (rule: Rule, switches: Switches): Switch =>
  switches[rule.id] ?? switches["*"] ?? "on";

/** The rules a scan of this surface runs. */
export const rulesFor = (surface: Surface, switches: Switches = SWITCHES): readonly Rule[] =>
  RULES.filter((rule) => rule.surfaces.includes(surface) && stateOf(rule, switches) !== "off");

/** The rules an Agent hears of: a doubtful answer never reaches one (./switches.ts). */
export const rulesTold = (surface: Surface, switches: Switches = SWITCHES): readonly Rule[] =>
  rulesFor(surface, switches).filter((rule) => stateOf(rule, switches) === "on");

export { SWITCHES, type Switch } from "./switches.js";
export { WB_VARIABLES } from "./color.js";
export { COMPONENTS, WIDGETS } from "./controls.js";
