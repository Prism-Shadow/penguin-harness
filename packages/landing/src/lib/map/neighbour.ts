/** Arrow keys on the map: the nearest place on screen that way. */
import type { Rect } from "./geometry";

export type Direction = "left" | "right" | "up" | "down";

/**
 * `candidates` are the places a reader can choose now, by id. A place straight ahead beats a
 * nearer one off to the side: distance across the direction counts double.
 */
export function neighbour(
  from: Rect,
  candidates: ReadonlyMap<string, Rect>,
  direction: Direction,
): string | null {
  const across = direction === "left" || direction === "right";
  const sign = direction === "right" || direction === "down" ? 1 : -1;
  const start = across ? from.x : from.y;
  const size = across ? from.w : from.h;
  let best: { id: string; cost: number } | null = null;
  for (const [id, rect] of candidates) {
    const at = across ? rect.x : rect.y;
    const length = across ? rect.w : rect.h;
    const ahead = sign > 0 ? at - (start + size) : start - (at + length);
    if (ahead < -Math.min(size, length) / 2) continue;
    const a = across ? { at: from.y, size: from.h } : { at: from.x, size: from.w };
    const b = across ? { at: rect.y, size: rect.h } : { at: rect.x, size: rect.w };
    const beside = Math.max(0, a.at - (b.at + b.size), b.at - (a.at + a.size));
    const off = Math.abs(a.at - b.at);
    const cost = Math.max(0, ahead) + beside * 2 + off * 0.05;
    if (best === null || cost < best.cost) best = { id, cost };
  }
  return best?.id ?? null;
}
