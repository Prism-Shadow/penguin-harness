/**
 * What each place on screen can say about itself in the room it has: its number, its sentence, the
 * names of what it holds, and, on a thread, of what is lit in it.
 */
import { useMemo } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../docs/map/src/types";
import { siteHref, writeAddress } from "../../lib/map/address";
import { clamp } from "../../lib/map/geometry";
import type { MapLayout } from "../../lib/map/layout";
import type { Face, Scene } from "../../lib/map/scene";
import { within } from "../../lib/map/thread";
import type { NodeIndex } from "../../lib/map/thread";
import { cardText, namesThatFit, textWidth } from "../../lib/map/words";
import { roleOf } from "./place-view";
import type { PlaceViewProps } from "./place-view";

type PlaceText = Pick<PlaceViewProps, "stat" | "sentence" | "holds" | "more">;

const NONE: readonly never[] = [];

export function usePlaceText({
  scene,
  layout,
  nodes,
  chips,
  scale,
  near,
  planned,
  locale,
}: {
  scene: Scene;
  layout: MapLayout;
  nodes: NodeIndex;
  /** The lit places each closed place holds. */
  chips: ReadonlyMap<string, string[]>;
  scale: number;
  /** False on the whole map, where only the capabilities are named. */
  near: boolean;
  planned: boolean;
  locale: SiteLocale;
}) {
  /** How many planned places each place holds, and the largest size of each kind. */
  const { later, largest, childrenOf } = useMemo(() => {
    const childrenOf = new Map<string, NodeSummary[]>();
    const later = new Map<string, number>();
    const largest = new Map<string, number>();
    for (const node of nodes.values()) {
      if (node.parent !== null)
        childrenOf.set(node.parent, [...(childrenOf.get(node.parent) ?? []), node]);
      if (node.size !== undefined)
        largest.set(node.kind, Math.max(largest.get(node.kind) ?? 0, node.size));
      if (node.status !== "planned") continue;
      for (let at = node.parent; at !== null; at = nodes.get(at)?.parent ?? null)
        later.set(at, (later.get(at) ?? 0) + 1);
    }
    return { later, largest, childrenOf };
  }, [nodes]);

  // As many of them by name as the place has room for, under its own name.
  const chipsIn = useMemo(() => {
    const at = new Map<string, { shown: PlaceViewProps["chips"]; more: number }>();
    for (const [id, inside] of chips) {
      if (layout.places.get(id)!.depth > 0) continue;
      const { rect } = layout.places.get(id)!;
      const names = inside.map((one) => nodes.get(one)!.title[locale]);
      const pad = clamp(scale * 18, 10, 26);
      const height = rect.h * scale - pad - clamp(scale * 27, 20, 42) - 2;
      const size = clamp(scale * 17, 12, 14);
      const fit = namesThatFit(names, rect.w * scale - 2 * pad, height, size);
      const shown = inside.slice(0, fit).map((one, index) => ({
        id: one,
        title: names[index]!,
        href: siteHref(writeAddress({ id: one })),
      }));
      at.set(id, { shown, more: names.length - fit });
    }
    return at;
  }, [chips, layout, nodes, locale, scale]);
  // What a closed place can say about itself in the room it has. From afar the regions keep to
  // their sentence: only the capabilities are named there.
  const texts = useMemo(() => {
    const at = new Map<string, PlaceText>();
    for (const { id, face } of scene.seen) {
      const place = layout.places.get(id)!;
      const role = roleOf(place);
      if (role === "group") {
        // Its sentence stands beside its name, on the same line.
        const { title, line } = nodes.get(id)!;
        const room = layout.places.get(id)!.rect.w * scale;
        const need =
          textWidth(title[locale], clamp(scale * 13, 12, 22)) +
          textWidth(line[locale], clamp(scale * 12, 12, 15));
        at.set(id, { stat: true, sentence: near && need + 12 < room, holds: NONE, more: 0 });
        continue;
      }
      if (face === "open") continue;
      const node = nodes.get(id)!;
      const inside = role === "region" ? undefined : chips.get(id);
      const names = (role === "region" && !near ? [] : (childrenOf.get(id) ?? []))
        .filter((child) => planned || child.status !== "planned")
        // What is on the thread comes first, marked.
        .map((child) => ({
          name: child.title[locale],
          lit: inside?.some((one) => within(nodes, one, child.id)) ?? false,
        }))
        .sort((a, b) => Number(b.lit) - Number(a.lit));
      const box = { w: place.rect.w * scale * 0.97, h: place.rect.h * scale * 0.97 };
      const kind = role === "tile" ? "capability" : role === "region" ? "region" : "other";
      const words = {
        title: node.title[locale],
        sentence: node.line[locale],
        names: names.map(({ name }) => name),
      };
      const k = scale / place.seenAt;
      const fit =
        face === "name" && role !== "region"
          ? { sentence: false, names: 0 }
          : cardText(words, box, k, kind);
      const stat = node.stat && `${node.stat.value[locale]} ${node.stat.label[locale]}`;
      const beside =
        textWidth(node.title[locale], clamp(k * (kind === "region" ? 16 : 13), 13, 30)) +
        textWidth(stat ?? "", clamp(k * 12, 12, 15));
      at.set(id, {
        stat: beside + clamp(k * 30, 30, 64) < box.w,
        sentence: fit.sentence,
        holds: names.slice(0, fit.names),
        more: fit.names === 0 ? 0 : names.length - fit.names,
      });
    }
    return at;
  }, [scene, layout, nodes, childrenOf, chips, scale, near, planned, locale]);
  const textOf = (id: string, face: Face, lit: boolean): PlaceText => {
    const text = texts.get(id);
    if (!text)
      return {
        sentence: face !== "name" || layout.places.get(id)!.depth === 0,
        stat: true,
        holds: NONE,
        more: 0,
      };
    return lit && layout.places.get(id)!.depth === 0 ? { ...text, holds: NONE, more: 0 } : text;
  };

  return { textOf, chipsIn, later, largest };
}
