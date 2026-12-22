/** What the reader sees of the Harness Map at a camera, and how the camera gets there. */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import { contains, cover, flight, frame, hold, toScreen, zoomAt } from "../src/lib/map/geometry";
import { lineBetween } from "../src/lib/map/lanes";
import { insideScale, layOut } from "../src/lib/map/layout";
import { neighbour } from "../src/lib/map/neighbour";
import { placeAt, sceneAt } from "../src/lib/map/scene";
import { litInside, shownAt, threadLines, threadOf } from "../src/lib/map/thread";
import { cardText, lineCount, namesThatFit, shortPath } from "../src/lib/map/words";

const { index } = splitAtlas(fixtureAtlas);
const nodes = new Map(index.nodes.map((node) => [node.id, node]));
const view = { x: 0, y: 0, w: 1440, h: 755 };
const layout = layOut(index.nodes, "wide", view);
const home = frame({ x: 0, y: 0, ...layout.size }, view, 1);
const inside = (id: string) => {
  const place = layout.places.get(id)!;
  return frame(place.rect, view, insideScale(place, view));
};
const seenIds = (camera: typeof home, planned = false) =>
  sceneAt(layout, camera, view, { planned }).seen.map(({ id }) => id);

describe("what the map shows at a scale", () => {
  it("names the regions and the capabilities from afar, and nothing else", () => {
    const kinds = new Set(seenIds(home).map((id) => nodes.get(id)!.kind));
    expect([...kinds].sort()).toEqual(["capability", "group", "region"]);
  });

  it("shows what a place holds once the reader is in it, and says where that is", () => {
    for (const { id, children } of layout.places.values()) {
      // The capabilities stand open on the world itself: all of them in view is the whole map.
      if (id === "capabilities") continue;
      const now = children.filter((child) => !layout.places.get(child)!.planned);
      if (now.length === 0) continue;
      expect(seenIds(inside(id)), id).toEqual(expect.arrayContaining(now));
      expect(placeAt(layout, inside(id), view), id).toBe(id);
    }
  });

  it("leaves planned places out until they are asked for", () => {
    const later = [...layout.places.values()].filter((place) => place.planned);
    expect(later.length).toBeGreaterThan(0);
    for (const { id, parent } of later) {
      expect(seenIds(inside(parent!))).not.toContain(id);
      expect(seenIds(inside(parent!), true)).toContain(id);
    }
  });

  it("is nowhere in particular on the whole map", () => {
    expect(placeAt(layout, home, view)).toBeNull();
  });
});

describe("the camera", () => {
  it("keeps the point under the pointer still while it zooms", () => {
    const pointer = { x: 300, y: 420 };
    const at = (camera: typeof home) => ({
      x: (pointer.x - camera.x) / camera.z,
      y: (pointer.y - camera.y) / camera.z,
    });
    const zoomed = zoomAt(home, pointer, 3.7);
    expect(at(zoomed).x).toBeCloseTo(at(home).x);
    expect(at(zoomed).y).toBeCloseTo(at(home).y);
  });

  it("flies from one view exactly to the other, rising on the way over a distance", () => {
    const from = inside("libraries");
    const to = inside("extensions");
    const { at, length } = flight(from, to, view);
    expect(length).toBeGreaterThan(0);
    expect(at(1)).toEqual(to);
    expect(at(0).x).toBeCloseTo(from.x);
    expect(at(0).z).toBeCloseTo(from.z);
    expect(at(0.5).z).toBeLessThan(Math.min(from.z, to.z));
  });

  it("cannot lose the map, however far it is dragged", () => {
    for (const x of [-1e5, 1e5])
      for (const y of [-1e5, 1e5]) {
        const { z } = inside("rules");
        const sheet = toScreen(
          { x: 0, y: 0, ...layout.size },
          hold({ x, y, z }, layout.size, view),
        );
        const shown =
          (Math.min(sheet.x + sheet.w, view.w) - Math.max(sheet.x, 0)) *
          (Math.min(sheet.y + sheet.h, view.h) - Math.max(sheet.y, 0));
        expect(shown).toBeGreaterThan(0.3 * view.w * view.h);
      }
  });

  it("goes to a place at the edge without showing emptiness beyond the map", () => {
    const camera = cover(inside("scenarios"), layout.size, view);
    expect(contains(toScreen({ x: 0, y: 0, ...layout.size }, camera), view, 1)).toBe(true);
  });
});

describe("the thread of a capability", () => {
  const thread = threadOf("capabilities/chat", nodes, index.edges)!;

  it("leads to its ways in, its libraries, what those rest on in the engine, and its plugins", () => {
    expect([...thread.ids].sort()).toEqual([
      "engine/core",
      "entrances/desktop",
      "entrances/web",
      "extensions/plugins/goal",
      "libraries/session",
    ]);
  });

  it("names each of them on the whole map, in the region that holds it", () => {
    const named = litInside(sceneAt(layout, home, view, { planned: false }), nodes, thread);
    expect(named.get("entrances")).toEqual(["entrances/desktop", "entrances/web"]);
    expect(named.get("libraries")).toEqual(["libraries/session"]);
    expect([...named.values()].flat().sort()).toEqual([...thread.ids].sort());
  });

  it("draws one line to each region it touches, ending inside it", () => {
    const lines = threadLines(thread, nodes, layout, 1);
    const touched = ["engine", "entrances", "extensions", "libraries"];
    const ends = lines.map(({ end }) =>
      touched.find((id) => contains(layout.places.get(id)!.rect, { ...end, w: 0, h: 0 })),
    );
    expect(ends.sort()).toEqual(touched);
  });

  it("runs down the margin of a phone's map, beside every region's text", () => {
    const phone = { x: 0, y: 0, w: 360, h: 595 };
    const narrow = layOut(index.nodes, "narrow", phone);
    const lines = threadLines(thread, nodes, narrow, 1);
    expect(lines).toHaveLength(4);
    for (const { end } of lines) expect(Math.min(end.x, narrow.size.w - end.x)).toBeLessThan(12);
  });

  it("does not exist for a place that connects to nothing", () => {
    expect(threadOf("capabilities", nodes, index.edges)).toBeNull();
    expect(threadOf("capabilities/chat", nodes, [])).toBeNull();
  });
});

describe("the way an example takes", () => {
  const step = "capabilities/chat/steering";
  const { opensAt } = layout.places.get("capabilities/chat")!;

  it("leads to the place itself once that shows, and to what holds it before", () => {
    expect(shownAt(layout, nodes, step, opensAt * 0.9)).toBe("capabilities/chat");
    expect(shownAt(layout, nodes, step, opensAt * 1.1)).toBe(step);
  });

  it("stops at the place whose panel tells of a detail the map does not draw", () => {
    const detail = { ...nodes.get(step)!, id: "capabilities/chat/steering/keys", parent: step };
    const all = new Map(nodes).set(detail.id, detail);
    expect(shownAt(layout, all, detail.id, opensAt * 1.1)).toBe(step);
  });
});

describe("a line between two places", () => {
  const PLANS_AT = [
    [layout, 1],
    [layout, 0.7],
    [layOut(index.nodes, "compact", { w: 1024, h: 620 }), 0.7],
    [layOut(index.nodes, "narrow", { w: 360, h: 595 }), 1],
  ] as const;

  it("joins any two regions or capabilities, and runs through neither region nor capability", () => {
    for (const [map, z] of PLANS_AT) {
      const ends = [...map.places.values()].filter(
        ({ id, depth }) =>
          (depth === 0 && id !== "capabilities") || (depth === 2 && id.startsWith("capabilities/")),
      );
      for (const a of ends)
        for (const b of ends) {
          const line = lineBetween(a.id, b.id, map, z);
          if (a === b) {
            expect(line).toBeNull();
            continue;
          }
          expect(contains(b.rect, { ...line!.end, w: 0, h: 0 }, 1e-6), `${a.id} ${b.id}`).toBe(
            true,
          );
          // Its corners, in order; the first and the last lie in its two places.
          const numbers = line!.d.match(/[A-Z][^A-Z]*/g)!.flatMap((step) => {
            const at = step.slice(1).trim().split(/\s+/).map(Number);
            return step[0] === "H" ? [] : [{ x: at[at.length - 2]!, y: at[at.length - 1]! }];
          });
          for (const point of numbers.slice(1, -1))
            for (const other of ends) {
              // A region's words keep clear of its edge by more than a line comes in.
              const inset = other.depth === 0 ? 9 / z : 1 / z;
              const { x, y, w, h } = other.rect;
              const words = { x: x + inset, y: y + inset, w: w - 2 * inset, h: h - 2 * inset };
              expect(contains(words, { ...point, w: 0, h: 0 }), `${a.id} ${b.id} ${other.id}`).toBe(
                false,
              );
            }
        }
    }
  });
});

describe("the text on a card", () => {
  const words = {
    title: "Session",
    sentence: "A conversation you can stop, pick up again or fork.",
    names: ["The Trace", "Resume", "Fork", "Compaction", "Background work", "Archive"],
  };

  it("shows its sentence whole or not at all, and names only after that", () => {
    let before = { sentence: false, names: 0 };
    for (let k = 1; k < 5; k += 0.25) {
      const now = cardText(words, { w: 160 * k, h: 90 * k }, k, "capability");
      if (now.names > 0) expect(now.sentence).toBe(true);
      if (before.sentence) expect(now.sentence).toBe(true);
      before = now;
    }
    expect(before).toMatchObject({ sentence: true, names: words.names.length });
  });

  it("says where it is in the code before what it goes with, and the file's name always", () => {
    const code = [
      { path: "library/session/src/web/chat/steer-mode.ts", role: "The choice of how to send" },
      { path: "packages/core/src/engine/steering.ts", role: "Merges it into the running Task" },
    ];
    const card = { ...words, names: [], code, ties: ["Goal mode"] };
    const seen = [90, 110, 130, 160, 220].map((h) => cardText(card, { w: 260, h }, 1, "other"));
    expect(seen.map((one) => one.code)).toEqual([...seen.map((one) => one.code)].sort());
    for (const one of seen) if (one.ties > 0) expect(one.code).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toMatchObject({ code: 2, ties: 1 });
    for (const width of [60, 140, 220, 400])
      expect(shortPath(code[0]!.path, width, 12)).toMatch(/steer-mode\.ts$/);
    expect(shortPath(code[0]!.path, 400, 12)).toBe(code[0]!.path);
  });

  it("leaves room to say how many names did not fit", () => {
    const all = namesThatFit(words.names, 1000, 24, 12);
    const few = namesThatFit(words.names, 220, 24, 12);
    expect(all).toBe(words.names.length);
    expect(few).toBeGreaterThan(0);
    expect(few).toBeLessThan(words.names.length);
    expect(namesThatFit(words.names, 220, 10, 12)).toBe(0);
  });

  it("gives Chinese the width it takes", () => {
    expect(lineCount("一段可以停下、续上、分叉的对话。", 150, 12)).toBe(2);
    expect(lineCount("A short line", 150, 12)).toBe(1);
  });
});

describe("the arrow keys", () => {
  const rects = new Map(
    [...layout.places.values()]
      .filter(({ id }) => nodes.get(id)!.kind === "capability")
      .map(({ id, rect }) => [id, rect]),
  );

  it("go to the place that way, and back", () => {
    for (const [id, rect] of rects) {
      const right = neighbour(rect, rects, "right");
      if (right === null) continue;
      expect(rects.get(right)!.x, id).toBeGreaterThan(rect.x);
      expect(neighbour(rects.get(right)!, rects, "left"), id).toBe(id);
    }
  });

  it("stop at the edge", () => {
    const leftmost = [...rects].sort(([, a], [, b]) => a.x - b.x)[0]!;
    expect(neighbour(leftmost[1], rects, "left")).toBeNull();
  });
});
