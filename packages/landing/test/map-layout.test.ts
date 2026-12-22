/**
 * The Harness Map's layout: every place gets a box, boxes never meet, and each has room for its
 * name by the time it is seen. Checked on the fixture map and on maps made up to be awkward
 * (many places, deep places, one place), for every canvas the page draws.
 */
import { describe, expect, it } from "vitest";
import { fixtureAtlas } from "../../docs/map/src/fixture";
import { splitAtlas } from "../../docs/map/src/chunks";
import type { NodeKind, NodeSummary } from "../../docs/map/src/types";
import { REGION_IDS } from "../../docs/map/src/types";
import { contains, overlaps } from "../src/lib/map/geometry";
import { insideScale, layOut } from "../src/lib/map/layout";
import type { MapLayout } from "../src/lib/map/layout";
import { planFor } from "../src/lib/map/plan";
import { cardText, textWidth } from "../src/lib/map/words";

const CANVASES = [
  { w: 1880, h: 860 },
  { w: 1440, h: 755 },
  { w: 1024, h: 620 },
  { w: 360, h: 595 },
];

const { index, world } = splitAtlas(fixtureAtlas);

function made(id: string, parent: string | null, kind: NodeKind, extra: Partial<NodeSummary> = {}) {
  const title = `Place ${id.split("/").pop()}`;
  const text = { zh: title, en: title };
  return {
    id,
    parent,
    kind,
    title: text,
    line: text,
    status: "shipped",
    weight: 1,
    ...extra,
  } as NodeSummary;
}

/** The regions, with `count` places in one of them, each holding `inner` more. */
function crowded(region: string, count: number, inner = 0): NodeSummary[] {
  return [
    ...REGION_IDS.map((id) => made(id, null, "region")),
    ...Array.from({ length: count }, (_, i) => [
      made(`${region}/p${i}`, region, "part"),
      ...Array.from({ length: inner }, (_, j) =>
        made(`${region}/p${i}/q${j}`, `${region}/p${i}`, "part"),
      ),
    ]).flat(),
  ];
}

const layered = [
  ...crowded("scenarios", 0),
  ...[0, 0, 0, 0, 1, 2, 2, 3, 4, 5, 5, 5, 5, 5, 6, 7, 8, 9].map((layer, i) =>
    made(`libraries/l${i}`, "libraries", "library", { layer }),
  ),
];

const MAPS: [string, NodeSummary[]][] = [
  ["the fixture", index.nodes],
  ["one place in a region", crowded("rules", 1)],
  ["sixty places in a region", crowded("repositories", 60)],
  ["places three levels deep", crowded("extensions", 7, 9)],
  ["a deep stack of layers", layered],
  [
    "names that cannot break",
    [
      ...crowded("repositories", 20),
      made(
        "repositories/x/model-message-stream-protocol-implementation",
        "repositories",
        "repository",
      ),
      made("repositories/x/internationalisationandlocalisation", "repositories", "repository"),
    ],
  ],
];

const eachMap = (
  check: (nodes: NodeSummary[], layout: MapLayout, view: { w: number; h: number }) => void,
) => {
  for (const [, nodes] of MAPS)
    for (const view of CANVASES) check(nodes, layOut(nodes, planFor(view.w), view), view);
};

describe("the Harness Map's layout", () => {
  it("places everything but what only the detail panel shows", () => {
    eachMap((nodes, layout) => {
      const expected = nodes.filter((node) => node.weight !== 3).map((node) => node.id);
      expect([...layout.places.keys()].sort()).toEqual(expected.sort());
    });
  });

  it("keeps each place inside the one that holds it, clear of its heading", () => {
    eachMap((_, { places }) => {
      for (const place of places.values()) {
        if (place.parent === null) continue;
        const holder = places.get(place.parent)!;
        const { rect, head, beside } = holder;
        const free = beside
          ? { ...rect, x: rect.x + head, w: rect.w - head }
          : { ...rect, y: rect.y + head, h: rect.h - head };
        expect(contains(free, place.rect, 1e-6), place.id).toBe(true);
      }
    });
  });

  it("never lets two places of one level meet", () => {
    eachMap((_, { places }) => {
      const levels = new Map<string | null, string[]>();
      for (const { id, parent } of places.values())
        levels.set(parent, [...(levels.get(parent) ?? []), id]);
      for (const level of levels.values())
        for (const [i, a] of level.entries())
          for (const b of level.slice(i + 1))
            expect(overlaps(places.get(a)!.rect, places.get(b)!.rect, 1e-6), `${a} ${b}`).toBe(
              false,
            );
    });
  });

  it("opens a place only once the names in it have room", () => {
    eachMap((nodes, { places }) => {
      const titles = new Map(nodes.map((node) => [node.id, node.title]));
      for (const { children, opensAt, id } of places.values()) {
        if (id === "capabilities" || places.get(id)!.parent === "capabilities") continue;
        for (const child of children) {
          const { w, h } = places.get(child)!.rect;
          const longest = Math.max(
            ...Object.values(titles.get(child)!)
              .flatMap((name) => name.split(/[\s-]/))
              .map((word) => textWidth(word, 12)),
          );
          expect(w * opensAt, child).toBeGreaterThanOrEqual(longest + 12);
          expect(h * opensAt, child).toBeGreaterThanOrEqual(28);
        }
      }
    });
  });

  it("shows what is in a place when the reader goes in", () => {
    eachMap((_, { places }, view) => {
      for (const place of places.values())
        if (place.children.length > 0)
          expect(insideScale(place, view), place.id).toBeGreaterThanOrEqual(place.opensAt);
    });
  });

  it("names every capability on the world itself, in a box a finger can hit", () => {
    for (const view of CANVASES) {
      const { places } = layOut(world.nodes, planFor(view.w), view);
      const capabilities = world.nodes.filter((node) => node.kind === "capability");
      expect(capabilities.length).toBeGreaterThan(0);
      for (const { id, parent } of capabilities) {
        expect(places.get(parent!)!.opensAt).toBe(0);
        expect(places.get(id)!.rect.w).toBeGreaterThanOrEqual(100);
        expect(places.get(id)!.rect.h).toBeGreaterThanOrEqual(44);
      }
    }
  });

  it("does not move a region or a capability when the rest of the map arrives", () => {
    for (const view of CANVASES) {
      const early = layOut(world.nodes, planFor(view.w), view);
      const full = layOut(index.nodes, planFor(view.w), view);
      for (const { id, kind } of world.nodes)
        if (kind === "region" || kind === "group" || kind === "capability")
          if (id.split("/").length === 1 || id.startsWith("capabilities/"))
            expect(full.places.get(id)!.rect).toEqual(early.places.get(id)!.rect);
    }
  });

  it("never puts a library under one it rests on, and says which band it is in", () => {
    for (const view of CANVASES) {
      const { places } = layOut(layered, planFor(view.w), view);
      const { bands } = places.get("libraries")!;
      expect(bands!.map(({ name }) => name)).toEqual(["assembly", "domains", "foundation"]);
      const libraries = layered.filter((node) => node.kind === "library");
      const top = (id: string) => places.get(id)!.rect.y;
      for (const a of libraries) {
        for (const b of libraries)
          if (a.layer! > b.layer!) expect(top(a.id)).toBeLessThanOrEqual(top(b.id));
        const { rect } = places.get(a.id)!;
        expect(bands!.filter((band) => contains(band.rect, rect, 1e-6))).toHaveLength(1);
      }
    }
  });

  it("gives every library room for its sentence the moment they show", () => {
    for (const [, nodes] of [["", index.nodes] as const, ["", layered] as const])
      for (const view of CANVASES) {
        const { places } = layOut(nodes, planFor(view.w), view);
        const { opensAt } = places.get("libraries")!;
        for (const node of nodes.filter(({ kind }) => kind === "library")) {
          const { w, h } = places.get(node.id)!.rect;
          const words = { title: node.title.en, sentence: node.line.en, names: [] };
          const box = { w: w * opensAt, h: h * opensAt + 0.5 };
          expect(cardText(words, box, 1, "other").sentence, node.id).toBe(true);
        }
      }
  });

  it("makes a card as high as it has things to say", () => {
    const code = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        path: `library/session/src/part-${i}.ts`,
        role: { zh: "它的一部分", en: "One part of it" },
      }));
    const nodes = [
      ...crowded("rules", 0),
      made("capabilities/talk", "capabilities", "group"),
      made("capabilities/chat", "capabilities/talk", "capability"),
      ...[2, 2, 2, 0, 0, 0].map((count, i) =>
        made(`capabilities/chat/p${i}`, "capabilities/chat", "part", { code: code(count) }),
      ),
    ];
    const { places } = layOut(nodes, "wide", CANVASES[1]!);
    const cards = places.get("capabilities/chat")!.children.map((id) => places.get(id)!.rect);
    const [first, last] = [cards[0]!, cards[cards.length - 1]!];
    expect(last.y).toBeGreaterThan(first.y);
    expect(last.h).toBeLessThan(first.h * 0.8);
  });

  it("narrows the cards that name their code before it takes their sentences", () => {
    const line = {
      zh: "常驻的服务：账号、对话运行和接口。",
      en: "The server: accounts, running Sessions, and routes.",
    };
    const nodes = [
      ...crowded("engine", 0),
      ...["one", "two", "three", "four"].map((name) =>
        made(`engine/${name}`, "engine", "part", { line }),
      ),
      ...Array.from({ length: 9 }, (_, i) =>
        made(`engine/one/p${i}`, "engine/one", "package", {
          line,
          code: [{ path: `packages/p${i}`, role: { zh: "包", en: "Package" } }],
        }),
      ),
    ];
    const { places } = layOut(nodes, "compact", CANVASES[2]!);
    const { children, opensAt } = places.get("engine/one")!;
    for (const id of children) {
      const { w, h } = places.get(id)!.rect;
      const words = { title: `Place p0`, sentence: line.en, names: [], icon: true };
      const box = { w: w * opensAt, h: h * opensAt + 0.5 };
      expect(cardText(words, box, 1, "other").sentence, id).toBe(true);
    }
  });

  it("sets four places side by side, not three and one", () => {
    for (const view of CANVASES.slice(0, 3)) {
      const { places } = layOut(crowded("rules", 4), planFor(view.w), view);
      const tops = places.get("rules")!.children.map((id) => places.get(id)!.rect.y);
      expect(tops.filter((top) => top === tops[0]).length).not.toBe(3);
    }
  });

  it("puts planned places after what is there today", () => {
    const nodes = [
      ...crowded("rules", 0),
      made("rules/later", "rules", "part", { status: "planned" }),
      made("rules/now", "rules", "part"),
    ];
    const layout = layOut(nodes, "wide", CANVASES[1]!);
    expect(layout.places.get("rules")!.children).toEqual(["rules/now", "rules/later"]);
  });
});
