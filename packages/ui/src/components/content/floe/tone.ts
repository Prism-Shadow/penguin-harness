/** Floe's five tones in the package's tone colours, and the mark each one wears. */
import type { FloeTone } from "@prismshadow/floe";
import type { ToneName } from "../../../tokens";
import { ICONS } from "../../icons/icons";

export const TONE_NAME: Readonly<Record<FloeTone, ToneName>> = {
  neutral: "neutral",
  info: "info",
  success: "success",
  warning: "attention",
  danger: "danger",
};

export const TONE_INK: Readonly<Record<FloeTone, string>> = {
  neutral: "text-fg-emphasis",
  info: "text-fg-emphasis",
  success: "text-tone-success-fg",
  warning: "text-tone-attention-fg",
  danger: "text-tone-danger-fg",
};

export const TONE_MARK: Readonly<
  Record<Exclude<FloeTone, "neutral">, { glyph: string; tint: string; ink: string }>
> = {
  info: { glyph: ICONS.info, tint: "bg-tone-info-bg", ink: "text-tone-info-fg" },
  success: { glyph: ICONS.checkCircle, tint: "bg-tone-success-bg", ink: "text-tone-success-fg" },
  warning: {
    glyph: ICONS.alertCircle,
    tint: "bg-tone-attention-bg",
    ink: "text-tone-attention-fg",
  },
  danger: { glyph: ICONS.triangleAlert, tint: "bg-tone-danger-bg", ink: "text-tone-danger-fg" },
};
