/**
 * A model group's mark, the way the kit site draws vendor marks (packages/kit-site/src/site/brand-mark.tsx):
 * Simple Icons (CC0) in the brand's own colour, a near-black or near-white brand following the
 * text colour so it reads on both themes. Simple Icons has no mark for OpenAI, Zhipu, Fireworks,
 * SiliconFlow, Atlas Cloud, Runcrate, TokenDance or Jina; those, and every user-defined group,
 * get the kit's initial tile (`ModelSelectorLogo` with no children). The custom group is a box.
 *
 * `ProviderMark` is the one way a group's logo is drawn in this library and the picker.
 */
import type * as React from "react";
import { BoxIcon } from "lucide-react";
import {
  siAnthropic,
  siDeepseek,
  siGooglegemini,
  siMinimax,
  siMoonshotai,
  siOpencode,
  siOpenrouter,
  siQwen,
  siVllm,
  type SimpleIcon,
} from "simple-icons";
import { ModelSelectorLogo, cn } from "@prismshadow/penguin-kit";

const MARKS: Record<string, SimpleIcon> = {
  anthropic: siAnthropic,
  deepseek: siDeepseek,
  google: siGooglegemini,
  minimax: siMinimax,
  moonshot: siMoonshotai,
  "opencode-go": siOpencode,
  openrouter: siOpenrouter,
  "qwen-token-plan": siQwen,
  "qwen-pay-as-you-go": siQwen,
  vllm: siVllm,
};

/**
 * The brand's own colour, or null when it is so dark or so light it would vanish on one of the
 * two themes (Anthropic, Moonshot, OpenCode): those follow the text colour.
 */
export function brandColor(icon: SimpleIcon): string | null {
  const n = parseInt(icon.hex, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return l < 0.03 || l > 0.8 ? null : `#${icon.hex}`;
}

/** The Simple Icons mark of a group as an svg, or null when Simple Icons has none. */
export function brandMark(providerId: string): React.ReactElement | null {
  const icon = Object.hasOwn(MARKS, providerId) ? MARKS[providerId] : undefined;
  if (icon === undefined) return null;
  return (
    <svg viewBox="0 0 24 24" fill={brandColor(icon) ?? "currentColor"} aria-hidden>
      <path d={icon.path} />
    </svg>
  );
}

/**
 * A group's mark in the kit's logo slot: its brand mark, a box for the custom group, or the
 * initial of its name.
 */
export function ProviderMark({
  id,
  label,
  className,
}: {
  /** The group id (`anthropic`, `custom`, a user-defined id). */
  id: string;
  /** The group's name: its initial stands in when there is no mark. */
  label: string;
  className?: string;
}) {
  const mark = id === "custom" ? <BoxIcon /> : brandMark(id);
  return (
    <ModelSelectorLogo provider={label} className={cn(className)}>
      {mark ?? undefined}
    </ModelSelectorLogo>
  );
}
