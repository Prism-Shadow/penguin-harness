/**
 * How the theme reveals a streaming reply, read from the root's `--ui-stream-*` tokens for the part
 * CSS can't do: how much of the text is on screen by now. Asked for through one observer on the root,
 * so a change of theme is heard, and a commit never forces a style pass to learn a token.
 */
import { useSyncExternalStore } from "react";
import type { StreamReveal } from "@prismshadow/penguin-kit/themes";

export interface StreamStyle {
  /** New text shows as it arrives (`instant`), word by word (`fade`) or by the letter. */
  reveal: StreamReveal;
  /** Characters per second of a paced reveal; 0 when the theme sets none. */
  rate: number;
  /** How long a newly revealed run fades in under `fade`, ms; 0 when the theme sets none. */
  fadeMs: number;
  /** The root asks for reduced motion (`data-motion="reduced"`). */
  reducedMotion: boolean;
}

/** What a document without the theme sheet reveals with. */
export const DEFAULT_STREAM_STYLE: StreamStyle = {
  reveal: "instant",
  rate: 0,
  fadeMs: 0,
  reducedMotion: false,
};

/** Above these a token is a typo, and is held to them. */
const MAX_RATE = 5000;
const MAX_FADE_MS = 2000;

const upTo = (max: number, value: number): number => (value > 0 ? Math.min(value, max) : 0);

/** A CSS duration (`360ms`, `0.36s`) in milliseconds; 0 for anything else. */
function durationMs(value: string): number {
  const [, amount, unit] = /^(-?[\d.]+)(ms|s)$/.exec(value.trim()) ?? [];
  return upTo(MAX_FADE_MS, Number.parseFloat(amount ?? "") * (unit === "s" ? 1000 : 1));
}

/** The style, from a reader of the root's custom properties and its `data-motion`. */
export function readStreamStyle(
  read: (name: string) => string,
  motion: string | null,
): StreamStyle {
  const keyword = read("--ui-stream-reveal").replace(/["'\s]/g, "");
  return {
    reveal: keyword === "fade" || keyword === "typewriter" ? keyword : "instant",
    rate: upTo(MAX_RATE, Number.parseFloat(read("--ui-stream-rate"))),
    fadeMs: durationMs(read("--ui-dur-reveal")),
    reducedMotion: motion === "reduced",
  };
}

/** What a reply is revealed with: at once where there is no rate or the reader wants less motion. */
export function effectiveReveal(style: StreamStyle, prefersReducedMotion: boolean): StreamReveal {
  if (style.rate <= 0 || style.reducedMotion || prefersReducedMotion) return "instant";
  return style.reveal;
}

/** `previous` itself while nothing in it changed: a new object would start every reveal's loop anew. */
export function nextStreamStyle(previous: StreamStyle | null, read: StreamStyle): StreamStyle {
  return previous !== null && JSON.stringify(previous) === JSON.stringify(read) ? previous : read;
}

let current: StreamStyle | null = null;
/** The root changed while no reply was there to hear it. */
let missed = false;
const listeners = new Set<() => void>();

function readRoot(): StreamStyle {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  return readStreamStyle(
    (name) => computed.getPropertyValue(name),
    root.getAttribute("data-motion"),
  );
}

function catchUp(): void {
  missed = listeners.size === 0;
  if (missed) return;
  const next = nextStreamStyle(current, readRoot());
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

/** Read once, and from then on watched for good: a page that comes back is not styled to read it. */
function snapshot(): StreamStyle {
  if (current === null) {
    current = readRoot();
    new MutationObserver(catchUp).observe(document.documentElement, { attributes: true });
  }
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (missed) catchUp();
  return () => {
    listeners.delete(listener);
  };
}

/** The theme's stream style; a reply renders again when the theme or the motion switch changes. */
export function useStreamStyle(): StreamStyle {
  return useSyncExternalStore(subscribe, snapshot, () => DEFAULT_STREAM_STYLE);
}
