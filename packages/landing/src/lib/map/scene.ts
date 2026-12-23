/**
 * What the reader sees at a camera: which places are on screen, which of them are open, and how
 * much each closed one can say. Meaning changes with scale here and nowhere else.
 */
import { overlaps, toScreen } from "./geometry";
import type { Camera, Rect } from "./geometry";
import type { MapLayout, Place } from "./layout";

/** `name`: its name alone. `card`: its name and its sentence. `open`: a heading over its children. */
export type Face = "name" | "card" | "open";

export interface Seen {
  id: string;
  face: Face;
}

export interface Scene {
  seen: Seen[];
  /** Changes exactly when the list does. */
  key: string;
}

/** From this size on a place has room for more than its name; a capability has its icon too. */
const CARD = { w: 150, h: 58 };
const CAPABILITY = { w: 190, h: 74 };

export function faceOf(place: Place, z: number): Face {
  if (z >= place.opensAt) return "open";
  const least = place.id.startsWith("capabilities/") && place.depth === 2 ? CAPABILITY : CARD;
  return place.rect.w * z >= least.w && place.rect.h * z >= least.h ? "card" : "name";
}

export function sceneAt(
  layout: MapLayout,
  camera: Camera,
  view: Rect,
  { planned }: { planned: boolean },
): Scene {
  const seen: Seen[] = [];
  const visit = (id: string) => {
    const place = layout.places.get(id)!;
    if (place.planned && !planned) return;
    if (!overlaps(toScreen(place.rect, camera), view)) return;
    const face = faceOf(place, camera.z);
    seen.push({ id, face });
    if (face !== "open") return;
    place.children.forEach(visit);
  };
  for (const id of layout.order) if (layout.places.get(id)!.depth === 0) visit(id);
  return { seen, key: seen.map(({ id, face }) => `${id}:${face[0]}`).join(" ") };
}

/**
 * The place the reader is in: the deepest open one that holds the middle of the view and fills
 * most of it. null is the world.
 */
export function placeAt(layout: MapLayout, camera: Camera, area: Rect): string | null {
  const x = (area.x + area.w / 2 - camera.x) / camera.z;
  const y = (area.y + area.h / 2 - camera.y) / camera.z;
  let inside: string | null = null;
  const visit = (id: string) => {
    const { rect, children, opensAt } = layout.places.get(id)!;
    if (x < rect.x || x > rect.x + rect.w || y < rect.y || y > rect.y + rect.h) return;
    const fills = Math.max((rect.w * camera.z) / area.w, (rect.h * camera.z) / area.h);
    if (fills < 0.7 || camera.z < opensAt) return;
    inside = id;
    children.forEach(visit);
  };
  // At the world's own scale the reader is in none of its regions, however wide one is.
  if (layout.size.w * camera.z > area.w * 1.25)
    for (const [id, place] of layout.places) if (place.depth === 0) visit(id);
  return inside;
}
