import { expect, it } from "vitest";
import { publicDeck } from "../workbenches/slides/public-deck.js";
import { templateDeck } from "../workbenches/slides/ui/templates.js";

it("shares the visible deck and linked states without private fields or unused assets", () => {
  const doc = templateDeck("en", "brief", "The pilot");
  const cover = doc.slides[0];
  const link = (id: string) => ({ id: "next", type: "text", html: "Next", link: id });
  Object.assign(doc, {
    collab: { room: "PRIVATE" },
    meta: { keywords: "PRIVATE_META" },
    assets: { logo: "data:image/png;base64,AAA", unused: "PRIVATE_ASSET" },
  });
  Object.assign(cover, { notes: "PRIVATE", comments: ["PRIVATE"], internalFlag: "PRIVATE" });
  Object.assign(cover.elements[0], {
    themeRefs: { fill: "accent" },
    metadata: "PRIVATE",
    link: "draft",
  });
  cover.elements.push(
    link("more"),
    { id: "hero", type: "image", src: "asset:logo", x: 0, y: 0, w: 100, h: 100 },
    { id: "ext", type: "text", html: "Site", link: "https://example.com" },
  );
  doc.slides.push(
    { id: "draft", hidden: true, elements: [link("more"), { id: "himg", type: "image", src: "asset:unused" }] },
    { id: "orphan", stateOf: cover.id, elements: [link("draft")] },
    { id: "more", stateOf: cover.id, elements: [link(cover.id)] },
  );
  const copy = publicDeck(JSON.stringify(doc));
  expect(copy.slides.map((s) => s.id)).toEqual(["cover", "scope", "stages", "decision", "more"]);
  expect(copy.slides[0].elements.find((e) => e.id === "next")?.link).toBe("more");
  expect(copy.slides[0].elements.find((e) => e.id === "ext")?.link).toBe("https://example.com");
  expect(copy.slides.at(-1)!.elements![0].link).toBe("cover");
  expect(copy.slides[0].elements![0]).not.toHaveProperty("link");
  expect(copy.slides[0].elements![0]).not.toHaveProperty("metadata");
  expect(copy.slides[0].elements![0].themeRefs).toEqual({ fill: "accent" });
  expect(copy.assets).toEqual({ logo: "data:image/png;base64,AAA" });
  expect(JSON.stringify(copy)).not.toContain("PRIVATE");
});

it("keeps gradient shapes, arrows, and standard ECharts options while scoping chart.source", () => {
  const doc = templateDeck("en", "brief", "Flow");
  const items = doc.slides[0].elements;
  const stops = [
    { at: 0, color: "#487eca" },
    { at: 1, color: "#2b595b" },
  ];
  Object.assign(items[0], {
    fill: "transparent",
    fillGradient: { angle: 80, stops },
    blur: 2,
    blend: "multiply",
  });
  const option = {
    legend: { left: "center" },
    dataZoom: [{ type: "inside", start: 1, end: 60 }],
    series: [{ type: "bar", data: [42, 55], label: { formatter: "{c}%" } }],
  };
  doc.slides[0].elements.push(
    {
      id: "arrow",
      type: "shape",
      shape: "line",
      fill: "transparent",
      from: { el: items[1].id, side: "right" },
      to: { el: items[2].id, side: "left" },
      lineEnd: "arrow",
    },
    {
      id: "chart-local",
      type: "chart",
      option,
      source: { tableId: "local", path: "PRIVATE_PATH" },
    },
    {
      id: "chart-other",
      type: "chart",
      option,
      source: { tableId: "other" },
    },
    { id: "local", type: "table", columns: [], rows: [] },
  );
  doc.slides[1].elements = [{ id: "other", type: "table", columns: [], rows: [] }];

  const published = publicDeck(JSON.stringify(doc)).slides[0].elements!;
  expect(published[0]).toEqual(items[0]);
  const chartLocal = published.find((e) => e.id === "chart-local");
  const chartOther = published.find((e) => e.id === "chart-other");
  expect(chartLocal?.option).toEqual(option);
  expect(chartLocal?.source).toEqual({ tableId: "local" });
  expect(chartOther?.source).toBeUndefined();
  expect(JSON.stringify(published)).not.toContain("PRIVATE_PATH");
});

it("rejects empty visible decks and unexpanded template fields when doc.meta exists", () => {
  const doc = templateDeck("en", "brief", "New project");
  expect(() => publicDeck(JSON.stringify({ ...doc, slides: [] }))).toThrow(
    "This presentation has no visible slides.",
  );
  doc.meta = { event: "Spring Meeting" };
  doc.slides[0].elements.find((el) => el.type === "text").html = "{{event}}";
  expect(() => publicDeck(JSON.stringify(doc))).toThrow(
    "Replace the fields with plain text before publishing.",
  );
});
