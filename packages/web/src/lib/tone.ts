/**
 * Semantic status tones: the one place a status colour is spelled out.
 *
 * Every status mark in the app — glyph inks, badge and strip surfaces, the small state dots —
 * picks a tone by meaning and never writes a palette class of its own. A tone says what the
 * mark *means*, not which state it belongs to, so two different states legitimately share one
 * tone and are told apart by shape and motion instead (the chat stream's spinning ring and the
 * session list's turning hourglass are both live work; one spins, one turns over).
 *
 * | tone        | meaning                                                     |
 * | ----------- | ----------------------------------------------------------- |
 * | `busy`      | executing right now                                          |
 * | `attention` | unfinished — waiting on time, on a queue, or on the user     |
 * | `success`   | finished well, healthy                                       |
 * | `link`      | a live connection held right now — in contact, not a verdict |
 * | `danger`    | failed, destructive, over a limit                            |
 * | `muted`     | settled; the mark should recede                              |
 *
 * What does NOT belong here: categorical palettes, where colour is an identity rather than a
 * judgement — the kit's colours for kinds (`--kind-1` to `--kind-7`), the timeline phase bars, the
 * page icons' accents, the terminal theme. Those must stay free
 * to grow a new hue without it reading as a new severity. Secondary body text
 * (`text-gray-500 dark:text-gray-400`) is typography, not a status tone, and stays inline too.
 */

export type Tone = "busy" | "attention" | "success" | "link" | "danger" | "muted";

/**
 * Ink for a glyph or a line of status text: the kit's status tokens, which every theme sets for
 * both modes. `attention` reads the theme's own ink instead: the kit's `--warning` is a fill made
 * to carry dark text, too pale to be read on a light page (1.7 : 1 in Frost).
 * `busy` and `success` deliberately share one: the app has never told them apart by colour, and
 * separate hues would invent a difference the user is not being asked to read. `muted` may only
 * mark a state already spelled out in adjacent text or in the mark's own accessible name —
 * receding is its entire job.
 */
export const toneInk: Record<Tone, string> = {
  busy: "text-success",
  attention: "text-(--ui-tone-attention-fg)",
  success: "text-success",
  link: "text-info",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

const SURFACE = {
  success: "bg-success/12 text-[color-mix(in_oklab,var(--success)_70%,var(--foreground))]",
  warning:
    "bg-warning/12 text-[color-mix(in_oklab,var(--ui-tone-attention-fg)_70%,var(--foreground))]",
  info: "bg-info/12 text-[color-mix(in_oklab,var(--info)_70%,var(--foreground))]",
  danger: "bg-destructive/12 text-[color-mix(in_oklab,var(--destructive)_70%,var(--foreground))]",
  muted: "bg-muted text-muted-foreground",
} as const;

/** Tinted background plus its own readable text, as the kit's Badge mixes them: badges, pills, soft notice strips. */
export const toneSurface: Record<Tone, string> = {
  busy: SURFACE.success,
  attention: SURFACE.warning,
  success: SURFACE.success,
  link: SURFACE.info,
  danger: SURFACE.danger,
  muted: SURFACE.muted,
};

/**
 * Fill for the 6px state dots. Each dot is accompanied by a label or folded into its row's
 * accessible name, so the fill is never the only carrier.
 */
export const toneDot: Record<Tone, string> = {
  busy: "bg-success",
  attention: "bg-(--ui-tone-attention-fg)",
  success: "bg-success",
  link: "bg-info",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/70",
};
