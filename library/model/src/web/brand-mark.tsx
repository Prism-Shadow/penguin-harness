/**
 * The marks of model providers and of the makers of the models themselves, the way the kit site
 * draws vendor marks (packages/kit-site/src/site/brand-mark.tsx; the two agree): Simple Icons
 * (CC0) in the brand's own colour, a near-black or near-white brand following the text colour.
 * PenguinHarness's own group, Penguin Go, wears the product's logo. OpenAI's comes from
 * the last version that had it. Simple Icons has no mark for xAI, StepFun, Fireworks, SiliconFlow,
 * Atlas Cloud, Runcrate, TokenDance, JellyToken or Jina, and a brand mark is never drawn by hand;
 * those, the custom group and every user-defined group get the kit's one provider glyph
 * (`ModelSelectorLogo` with no logo: a box). Nothing is drawn as a letter of its name.
 *
 * `ProviderMark` is the one way a group's logo is drawn, `ModelMark` the one way a model's is.
 */
import type * as React from "react";
import {
  siAnthropic,
  siBytedance,
  siClaude,
  siDeepseek,
  siGooglegemini,
  siKimi,
  siMeituan,
  siMeta,
  siMinimax,
  siMistralai,
  siModelscope,
  siMoonshotai,
  siNvidia,
  siOllama,
  siOpencode,
  siOpenrouter,
  siQwen,
  siTencenthy,
  siVllm,
  siXiaohongshu,
  siXiaomi,
  siZdotai,
  type SimpleIcon,
} from "simple-icons";
import { ModelSelectorLogo, cn } from "@prismshadow/penguin-kit";
import { PENGUIN_LOGO_URL } from "@prismshadow/penguin-web/internal";

/** What a mark needs of an icon. */
type Mark = Pick<SimpleIcon, "title" | "hex" | "path">;

/** From simple-icons 15.22.0; later versions no longer have it. */
const siOpenai: Mark = {
  title: "OpenAI",
  hex: "412991",
  path: "M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z",
};

/** The groups PenguinHarness runs itself: they wear the product's own logo. */
const OWN_GROUPS = new Set(["penguin-go"]);

const MARKS: Record<string, Mark> = {
  anthropic: siAnthropic,
  deepseek: siDeepseek,
  google: siGooglegemini,
  minimax: siMinimax,
  modelscope: siModelscope,
  moonshot: siMoonshotai,
  ollama: siOllama,
  openai: siOpenai,
  "opencode-go": siOpencode,
  openrouter: siOpenrouter,
  "qwen-token-plan": siQwen,
  "qwen-pay-as-you-go": siQwen,
  vllm: siVllm,
  zhipu: siZdotai,
};

/**
 * Whose a model is, by the family its name starts with. `null`: a known maker Simple Icons has no
 * mark for, which gets the box even where its provider has a mark (a Grok on OpenRouter is not
 * OpenRouter's).
 */
const MAKERS: ReadonlyArray<readonly [family: RegExp, mark: Mark | null]> = [
  [/\bclaude/, siClaude],
  [/\bdeepseek/, siDeepseek],
  [/\bgemini|\bnano.banana/, siGooglegemini],
  [/\bqwen|\bqwq/, siQwen],
  [/\bglm|\bchatglm/, siZdotai],
  [/\bkimi/, siKimi],
  [/\bminimax/, siMinimax],
  [/\bhy\d|\bhunyuan/, siTencenthy],
  [/\bmimo/, siXiaomi],
  [/\bseed(ream|ance)?\b|\bdoubao/, siBytedance],
  [/\blongcat/, siMeituan],
  [/\bmuse|\bllama/, siMeta],
  [/\bnemotron/, siNvidia],
  [/\bdots/, siXiaohongshu],
  [/\b(mi|mini|code|dev|magi|pix)stral/, siMistralai],
  [/\bfree models router/, siOpenrouter],
  [/\bgpt|\bo[134]\b/, siOpenai],
  [/\bgrok|\bstep\b|\bling\b|\binkling|\bflint|\batria|\bjina|\bfish/, null],
];

const makers = new Map<string, Mark | null | undefined>();

/** The maker's mark for a model's name, null for one without a mark, undefined for no known maker. */
function makerOf(name: string): Mark | null | undefined {
  if (!makers.has(name)) {
    const text = name.toLowerCase();
    let at = Infinity;
    let found: Mark | null | undefined;
    for (const [family, mark] of MAKERS) {
      const index = text.search(family);
      if (index < 0 || index >= at) continue;
      at = index;
      found = mark;
    }
    makers.set(name, found);
  }
  return makers.get(name);
}

type Rgb = [number, number, number];

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** What a mark stands on at most: the tile of a light popup, and of a dark one. */
const LIGHT_TILE = luminance([241, 241, 241]);
const DARK_TILE = luminance([60, 61, 62]);

/** The colour, moved toward black or white only as far as 3:1 against the tile asks. */
function against(rgb: Rgb, tile: number): string {
  const ink = tile > 0.5 ? 0 : 255;
  for (let step = 0; ; step++) {
    const mixed = rgb.map((c) => Math.round(c + ((ink - c) * step) / 32)) as Rgb;
    const [low, high] = [luminance(mixed), tile].sort((a, b) => a - b) as [number, number];
    if (step === 32 || (high + 0.05) / (low + 0.05) >= 3) {
      return `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
    }
  }
}

const colors = new Map<string, string | null>();

/**
 * The brand's own colour, a shade darker on light or lighter on dark where it would fall under 3:1
 * there (NVIDIA, Qwen); null when it is so dark or so light that it follows the text colour
 * (Anthropic, Kimi, Z.ai).
 */
export function brandColor(icon: Mark): string | null {
  let color = colors.get(icon.hex);
  if (color === undefined) {
    const n = parseInt(icon.hex, 16);
    const rgb: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const l = luminance(rgb);
    color =
      l < 0.03 || l > 0.8
        ? null
        : `light-dark(${against(rgb, LIGHT_TILE)}, ${against(rgb, DARK_TILE)})`;
    colors.set(icon.hex, color);
  }
  return color;
}

function drawn(icon: Mark, ink = false): React.ReactElement {
  const fill = ink ? "currentColor" : (brandColor(icon) ?? "currentColor");
  return (
    <svg viewBox="0 0 24 24" style={{ fill }} aria-hidden>
      <path d={icon.path} />
    </svg>
  );
}

/** The Simple Icons mark of a group as an svg, or null when Simple Icons has none. */
export function brandMark(providerId: string, ink = false): React.ReactElement | null {
  const icon = Object.hasOwn(MARKS, providerId) ? MARKS[providerId] : undefined;
  return icon === undefined ? null : drawn(icon, ink);
}

/** On a button: no tile, the ink of the words beside the mark and the height of their letters. */
const INK =
  "size-[1.15em] rounded-none bg-transparent text-inherit [&_svg[data-slot=model-selector-logo-glyph]]:size-full";

/**
 * A group's mark in the kit's logo slot: its brand mark, the product's logo for its own group, or
 * the kit's provider glyph.
 */
export function ProviderMark({
  id,
  label,
  ink = false,
  className,
}: {
  /** The group id (`anthropic`, `custom`, a user-defined id). */
  id: string;
  /** The group's name, for the slot's `data-provider`; it is never drawn. */
  label: string;
  /** Drawn for a button that names a chosen model ({@link ModelMark}). */
  ink?: boolean;
  className?: string;
}) {
  const mark = brandMark(id, ink);
  if (mark !== null)
    return (
      <ModelSelectorLogo provider={label} className={cn(ink && INK, className)}>
        {mark}
      </ModelSelectorLogo>
    );
  return (
    <ModelSelectorLogo
      provider={label}
      className={cn(ink && INK, OWN_GROUPS.has(id) && "rounded-[22%]", className)}
      {...(OWN_GROUPS.has(id) && { src: PENGUIN_LOGO_URL })}
    />
  );
}

/** The maker's mark by the name a model is shown by, else by its id. */
function makerFor(name: string, modelId: string): Mark | null | undefined {
  const maker = makerOf(name);
  return maker === undefined ? makerOf(modelId.slice(modelId.lastIndexOf("/") + 1)) : maker;
}

/** Whether every one of these models would wear the same mark: it then says nothing about them. */
export function oneMark(
  models: readonly { provider: string; modelId: string; name: string }[],
): boolean {
  const drawnFor = ({ provider, modelId, name }: (typeof models)[number]) => {
    const maker = makerFor(name, modelId);
    if (maker !== undefined) return maker?.path ?? null;
    return Object.hasOwn(MARKS, provider) ? MARKS[provider]!.path : provider;
  };
  return models.every((model) => drawnFor(model) === drawnFor(models[0]!));
}

/** A mark as data, for a page that can't import this: a 24 by 24 path, and its colour or the text's. */
export interface ModelMarkData {
  path: string;
  color: string | null;
}

/**
 * What {@link ModelMark} draws, as data for a workbench's page: the mark, null for the box, and
 * undefined where the page draws the provider its own way (it is PenguinHarness's, or has no mark).
 */
export function modelMarkData(
  provider: string,
  modelId: string,
  name: string,
): ModelMarkData | null | undefined {
  const maker = makerFor(name, modelId);
  if (maker === null) return null;
  const mark = maker ?? (Object.hasOwn(MARKS, provider) ? MARKS[provider] : undefined);
  return mark && { path: mark.path, color: brandColor(mark) };
}

/**
 * A model's mark: its maker's, whichever provider serves it (a Claude is Anthropic's Claude on
 * OpenRouter too); its provider's where the name tells no maker.
 */
export function ModelMark({
  provider,
  modelId,
  name,
  ink = false,
  className,
}: {
  provider: string;
  modelId: string;
  /** The name it is shown by. */
  name: string;
  /** On a button that names the chosen model: one ink with the words, no tile. */
  ink?: boolean;
  className?: string;
}) {
  const maker = makerFor(name, modelId);
  if (maker === undefined)
    return <ProviderMark id={provider} label={provider} ink={ink} className={cn(className)} />;
  return (
    <ModelSelectorLogo provider={maker?.title ?? provider} className={cn(ink && INK, className)}>
      {maker === null ? null : drawn(maker, ink)}
    </ModelSelectorLogo>
  );
}

/**
 * A model named in a line of facts: its mark in the ink of the text, then its name, or `children`
 * where the line says more than the name (its group, its id). The mark is read from the name alone.
 */
export function ModelName({
  children,
  ...model
}: {
  provider: string;
  modelId: string;
  name: string;
  children?: React.ReactNode;
}) {
  return (
    <>
      <span className="me-1.5 inline-flex align-[-0.15em]">
        <ModelMark ink {...model} />
      </span>
      {children ?? model.name}
    </>
  );
}
