/**
 * What each place on screen can say about itself in the room it has: its number, its sentence,
 * the names of what it holds or, where the map goes no deeper, where it is in the code. A region
 * from afar names what is in it on one line; on a thread, what is lit in it, in the same spot.
 */
import { useMemo } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import type { NodeSummary } from "../../../../docs/map/src/types";
import { siteHref, writeAddress } from "../../lib/map/address";
import { wordsOf } from "../../lib/map/cards";
import type { Cards } from "../../lib/map/cards";
import { clamp } from "../../lib/map/geometry";
import type { MapLayout } from "../../lib/map/layout";
import { faceOf } from "../../lib/map/scene";
import type { Face, Scene } from "../../lib/map/scene";
import { within } from "../../lib/map/thread";
import type { NodeIndex } from "../../lib/map/thread";
import {
  cardText,
  innerWidth,
  lineCount,
  namesThatFit,
  nameSizeOf,
  shortPath,
  smallSize,
  textWidth,
} from "../../lib/map/words";
import { S } from "../../lib/strings";
import { roleOf } from "./place-view";
import type { PlaceViewProps } from "./place-view";

type PlaceText = Pick<
  PlaceViewProps,
  "stat" | "sentence" | "holds" | "more" | "code" | "moreCode" | "ties" | "moreTies" | "slot"
> & {
  /** The height left under all of it, in px. */
  spare: number;
};

const NONE: readonly never[] = [];
const SILENT: PlaceText = {
  stat: true,
  sentence: false,
  holds: NONE,
  more: 0,
  code: NONE,
  moreCode: 0,
  ties: NONE,
  moreTies: 0,
  slot: null,
  spare: 0,
};

export function usePlaceText({
  scene,
  layout,
  nodes,
  cards,
  chips,
  scale,
  near,
  planned,
  locale,
}: {
  scene: Scene;
  layout: MapLayout;
  nodes: NodeIndex;
  cards: Cards;
  /** The lit places each closed place holds. */
  chips: ReadonlyMap<string, string[]>;
  scale: number;
  /** False on the whole map, where only the capabilities have a place of their own. */
  near: boolean;
  planned: boolean;
  locale: SiteLocale;
}) {
  /** How many planned places each place holds, how many there are in it, the largest sizes. */
  const { later, largest, count } = useMemo(() => {
    const later = new Map<string, number>();
    const largest = new Map<string, number>();
    for (const node of nodes.values()) {
      if (node.size !== undefined)
        largest.set(node.kind, Math.max(largest.get(node.kind) ?? 0, node.size));
      if (node.status !== "planned") continue;
      for (let at = node.parent; at !== null; at = nodes.get(at)?.parent ?? null)
        later.set(at, (later.get(at) ?? 0) + 1);
    }
    const count = (id: string): number =>
      cards.get(id)!.holds.reduce((total, { id: child }) => total + count(child), 0) || 1;
    return { later, largest, count };
  }, [nodes, cards]);

  /** The closed regions' sentences and names: a slot under the sentence, filled from the start. */
  const regions = useMemo(() => {
    const size = clamp(scale * 13, 12, 14);
    const row = size * 1.6;
    const at = new Map<string, { sentence: boolean; slot: PlaceViewProps["slot"] }>();
    const boxes = [...layout.places.values()]
      .filter(({ depth, id }) => depth === 0 && id !== "capabilities")
      .map((place) => {
        const width = innerWidth(place.rect.w * scale, "region", scale);
        const line = clamp(scale * 12, 12, 14);
        const name = nameSizeOf("region", scale) * 1.3;
        const pad = clamp(scale * 18, 10, 26);
        const lines = lineCount(nodes.get(place.id)!.line[locale], width, line);
        const under = { bare: pad + name + 4, full: pad + name + 8 + lines * line * 1.45 };
        return { place, width, under, height: place.rect.h * scale };
      });
    for (const { place, width, under, height } of boxes) {
      const { id } = place;
      // Side by side the regions say as much as one another, on the same lines.
      const beside = boxes.filter((one) => one.place.rect.y === place.rect.y);
      const full = Math.max(...beside.map((one) => one.under.full));
      const sentence = full + row + 4 <= height;
      const top = sentence ? full : under.bare;
      const lit = chips.get(id);
      const all = lit
        ? lit.map((one) => ({ key: one, title: nodes.get(one)!.title[locale], many: 1 }))
        : ((near ? undefined : place.bands)?.map(({ name }) => ({
            key: name,
            title: S.map.bands[name].name,
            many: 0,
          })) ??
          place.children
            .filter((one) => planned || !layout.places.get(one)!.planned)
            .map((one) => ({ key: one, title: nodes.get(one)!.title[locale], many: count(one) })));
      const room = near ? height - top - 4 : Math.min(height - top, row + 2);
      const fit = namesThatFit(
        all.map(({ title }) => title),
        width,
        // Its rows are a little lower than those of the chips on a card.
        Math.max(room, 0) * (1.7 / 1.6) + 2,
        size,
      );
      at.set(id, {
        sentence,
        slot: {
          top,
          lit: lit !== undefined,
          names: all.slice(0, fit).map(({ key, title }) => ({
            key,
            title,
            href: nodes.has(key) ? siteHref(writeAddress({ id: key })) : null,
          })),
          more: all.slice(fit).reduce((total, { many }) => total + many, 0),
        },
      });
    }
    return at;
  }, [chips, layout, nodes, planned, count, locale, scale, near]);

  const texts = useMemo(() => {
    const at = new Map<string, PlaceText>();
    const fits = (id: string) => {
      const place = layout.places.get(id)!;
      const words = wordsOf(cards.get(id)!, locale);
      const tile = roleOf(place) === "tile";
      const kind = tile ? "capability" : "other";
      const k = scale / place.seenAt;
      const spare = tile ? 0.97 : 1;
      const box = { w: place.rect.w * scale * spare, h: place.rect.h * scale * spare + 0.5 };
      return {
        width: innerWidth(box.w, kind, k),
        small: smallSize(k),
        ...(faceOf(place, scale) === "name"
          ? { sentence: false, names: 0, code: 0, bare: false, ties: 0, spare: 0 }
          : cardText(words, box, k, kind)),
      };
    };
    /** Whether its number has room beside its name, and that of every place beside it. */
    const statFits = (id: string): boolean => {
      const { parent } = layout.places.get(id)!;
      return (parent === null ? [id] : layout.places.get(parent)!.children).every(oneStatFits);
    };
    const oneStatFits = (id: string) => {
      const { stat, title } = nodes.get(id)!;
      if (!stat) return true;
      const place = layout.places.get(id)!;
      const region = place.depth === 0;
      const k = scale / place.seenAt;
      const text = `${stat.value[locale]} ${stat.label[locale]}`;
      const row =
        textWidth(title[locale], nameSizeOf(region ? "region" : "other", k)) +
        textWidth(text, clamp(k * 12, 12, 14));
      return row + clamp(k * 44, 40, 72) < place.rect.w * scale;
    };
    // Places side by side say as much as one another: what one of them has no room for, none says.
    const asOne = new Map<string, boolean>();
    const together = (id: string): boolean => {
      const place = layout.places.get(id)!;
      const tile = roleOf(place) === "tile";
      const key = tile ? "tiles" : place.parent!;
      const known = asOne.get(key);
      if (known !== undefined) return known;
      const group = tile
        ? layout.places.get("capabilities")!.children.flatMap((g) => layout.places.get(g)!.children)
        : layout.places.get(key)!.children;
      const all = group
        .filter((one) => planned || !layout.places.get(one)!.planned)
        .every((one) => fits(one).sentence);
      asOne.set(key, all);
      return all;
    };
    // The same for where they are in the code; in one row, all with what is there or none.
    const coded = new Map<string, { any: boolean; bare: Set<number> }>();
    const codeOf = (id: string): "full" | "bare" | null => {
      const { parent, rect } = layout.places.get(id)!;
      let known = coded.get(parent!);
      if (!known) {
        const all = layout.places
          .get(parent!)!
          .children.filter((one) => cards.get(one)!.code.length > 0)
          .filter((one) => planned || !layout.places.get(one)!.planned)
          .map((one) => ({ top: layout.places.get(one)!.rect.y, ...fits(one) }));
        known = {
          any: all.every(({ code }) => code > 0),
          bare: new Set(all.filter(({ bare }) => bare).map(({ top }) => top)),
        };
        coded.set(parent!, known);
      }
      return !known.any ? null : known.bare.has(rect.y) ? "bare" : "full";
    };
    for (const { id, face } of scene.seen) {
      const place = layout.places.get(id)!;
      const role = roleOf(place);
      if (role === "group") {
        // Its sentence stands beside its name, on the same line.
        const { title, line } = nodes.get(id)!;
        const room = place.rect.w * scale;
        const need =
          textWidth(title[locale], clamp(scale * 13, 12, 22)) +
          textWidth(line[locale], clamp(scale * 12, 12, 15));
        at.set(id, { ...SILENT, sentence: near && need * 1.06 + 12 < room });
        continue;
      }
      if (face === "open" || role === "main") {
        at.set(id, { ...SILENT, sentence: true });
        continue;
      }
      if (role === "region") {
        at.set(id, { ...SILENT, stat: statFits(id), ...regions.get(id)! });
        continue;
      }
      if (!together(id)) {
        at.set(id, { ...SILENT, stat: statFits(id) });
        continue;
      }
      const { names, ties, width, small, ...room } = fits(id);
      const card = cards.get(id)!;
      const how = role === "tile" ? null : codeOf(id);
      const code = how === null ? 0 : how === "bare" ? Math.min(1, room.code) : room.code;
      const inside = chips.get(id);
      const held = card.holds
        // What is on the thread comes first, marked.
        .map((child: NodeSummary) => ({
          name: child.title[locale],
          lit: inside?.some((one) => within(nodes, one, child.id)) ?? false,
        }))
        .sort((a, b) => Number(b.lit) - Number(a.lit));
      const moreCode = card.code.length - code;
      at.set(id, {
        ...SILENT,
        stat: statFits(id),
        sentence: true,
        holds: held.slice(0, names),
        more: names === 0 ? 0 : held.length - names,
        code: card.code.slice(0, code).map(({ path, role: does }, index) => ({
          path,
          // The count of the rest stands at the end of the last one's line.
          text: shortPath(path, width - (moreCode > 0 && index === code - 1 ? 28 : 0), small),
          role: how === "bare" ? null : does && does[locale],
        })),
        moreCode: code === 0 ? 0 : moreCode,
        spare: room.spare,
        ties: card.ties.slice(0, ties),
        moreTies: ties === 0 ? 0 : card.ties.length - ties,
      });
    }
    return at;
  }, [scene, layout, nodes, cards, chips, scale, near, planned, locale, regions]);
  const textOf = (id: string, face: Face): PlaceText =>
    texts.get(id) ?? { ...SILENT, sentence: face !== "name" };

  return { textOf, later, largest };
}
