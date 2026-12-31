import { expect, it } from "vitest";
import { publicDeck } from "../workbenches/slides/public-deck.js";
import { templateDeck } from "../workbenches/slides/ui/templates.js";

it("shares the visible deck and linked states without the working file's private data", () => {
  const doc = templateDeck("en", "brief", "The pilot");
  const cover = doc.slides[0];
  const link = (id: string) => ({ id: "next", type: "text", html: "Next", link: id });
  Object.assign(doc, { collab: { room: "PRIVATE" }, assets: { unused: "PRIVATE" } });
  Object.assign(cover, { notes: "PRIVATE", comments: ["PRIVATE"] });
  Object.assign(cover.elements[0], {
    themeRefs: { fill: "accent" },
    metadata: "PRIVATE",
    link: "draft",
  });
  cover.elements.push(link("more"));
  doc.slides.push(
    { id: "draft", hidden: true, elements: [link("more")] },
    { id: "orphan", stateOf: cover.id, elements: [link("draft")] },
    { id: "more", stateOf: cover.id, elements: [link(cover.id)] },
  );
  const copy = publicDeck(JSON.stringify(doc));
  expect(copy.slides.map((s) => s.id)).toEqual(["cover", "scope", "stages", "decision", "more"]);
  expect(copy.slides[0].elements.at(-1).link).toBe("more");
  expect(copy.slides.at(-1).elements[0].link).toBe("cover");
  expect(copy.slides[0].elements[0]).not.toHaveProperty("link");
  expect(copy.slides[0].elements[0].themeRefs).toEqual({ fill: "accent" });
  expect(JSON.stringify(copy)).not.toContain("PRIVATE");
});

it("keeps a gradient-only shape and the elements an arrow follows", () => {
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
  const from = { el: items[1].id, side: "right" };
  const to = { el: items[2].id, side: "left" };
  items.push({
    id: "arrow",
    type: "shape",
    shape: "line",
    fill: "transparent",
    from,
    to,
    lineEnd: "arrow",
  });
  const published = publicDeck(JSON.stringify(doc)).slides[0].elements;
  expect(published[0]).toEqual(items[0]);
  expect(published.at(-1)).toEqual(items.at(-1));
});

it("does not publish an empty site or quietly drop an unsupported drawing", () => {
  const doc = templateDeck("en", "brief", "New project");
  expect(() => publicDeck(JSON.stringify({ ...doc, slides: [] }))).toThrow(
    "This presentation has no visible slides.",
  );
  doc.slides[0].elements.push({ type: "image", src: "asset:logo" });
  expect(() => publicDeck(JSON.stringify(doc))).toThrow(
    "Only text, shapes, tables and charts can be published.",
  );
});

it("keeps only a chart's link to a public table on the same slide", () => {
  const doc = templateDeck("en", "brief", "Agenda");
  const option = {
    dataZoom: [{ type: "inside", start: 1, end: 60 }],
    series: [{ type: "pie", data: [42, 55], label: { formatter: "{d}%" } }],
  };
  const chart = (tableId: string) => ({
    type: "chart",
    option,
    id: "chart-" + tableId,
    source: { tableId, path: "PRIVATE" },
  });
  doc.slides[0].elements = [
    chart("local"),
    chart("other"),
    chart("text"),
    { id: "local", type: "table", columns: [], rows: [] },
    { id: "text", type: "text", html: "Text" },
  ];
  doc.slides[1].elements = [{ id: "other", type: "table", columns: [], rows: [] }];
  const [linked, other, text] = publicDeck(JSON.stringify(doc)).slides[0].elements;
  expect(linked.option).toEqual(option);
  expect(linked.source).toEqual({ tableId: "local" });
  expect(other.source).toBeUndefined();
  expect(text.source).toBeUndefined();
  for (const ignored of [
    { legend: { left: "PRIVATE" } },
    { series: [{ type: "bar", label: { formatter: "PRIVATE" } }] },
    { series: [{ type: "bar", lineStyle: { color: "PRIVATE" } }] },
    { grid: { hint: "PRIVATE" } },
  ]) {
    doc.slides[0].elements[0].option = ignored;
    expect(() => publicDeck(JSON.stringify(doc))).toThrow("This chart cannot be shared");
  }
});
