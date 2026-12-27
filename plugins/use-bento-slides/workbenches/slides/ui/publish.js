// Bento's saved file also contains notes, hidden slides and authoring state. Start with
// drawing fields, not a copy of the file with a few known private properties deleted.
import { editorToken } from "./bridge.js";
import { loadPowerPoint } from "./powerpoint.js";

const box =
  "id type x y w h rotation opacity role morphId link locked group groupId showOnHover shadow fx";
const gradient = "angle stops";
const connector = "el side";
const fields = {
  deck: "format version title size theme present slides",
  size: "width height",
  theme: "accent background color fontFamily headingFamily chartPalette",
  present: "controls morphSeconds numberHidden progress slideNumber typeWriterSeconds",
  slides: "id name background transition stateOf hover unnumbered elements",
  hover: "type dim default",
  text:
    box +
    " html align valign color colorGradient fontFamily fontSize fontWeight letterSpacing lineHeight textStroke",
  textStroke: "color width",
  shape:
    box +
    " shape d pathBox fill fillGradient stroke strokeWidth strokeStyle strokeDash radius heads lineStart lineEnd from to",
  from: connector,
  to: connector,
  colorGradient: gradient,
  fillGradient: gradient,
  stops: "at color",
  shadow: "blur color x y",
  fx: "ambient countUp enter enterDur ken loop order step typeWriter",
  ken: "dir duration scale",
  loop: "delay distance duration ease path speeds type",
  table: box + " header columns rows style",
  columns: "w",
  rows: "cells",
  cells: "align bg bold color html",
  style:
    "borderColor borderWidth cellPadX cellPadY color fontFamily fontSize headerBg headerColor radius zebra",
  chart: box + " preset option source",
  source: "tableId",
  option: "color series xAxis yAxis legend grid tooltip textStyle",
  series:
    "type name data yAxisIndex barWidth smooth symbol symbolSize radius itemStyle lineStyle areaStyle label",
  data: "name value itemStyle",
  xAxis: "type data min max name axisLabel axisLine splitLine",
  yAxis: "type data min max name axisLabel axisLine splitLine",
  legend: "show top bottom left right data textStyle",
  grid: "top right bottom left containLabel",
  tooltip: "show trigger formatter",
  textStyle: "color fontFamily fontSize fontWeight formatter",
  axisLabel: "color fontFamily fontSize fontWeight formatter",
  axisLine: "show lineStyle",
  splitLine: "show lineStyle",
  itemStyle: "color borderRadius borderColor borderWidth opacity",
  lineStyle: "color width type opacity",
  areaStyle: "color opacity",
  label: "color show position formatter fontSize",
};

function drawing(value, key) {
  if (Array.isArray(value)) return value.map((v) => drawing(v, key));
  if (value === null || typeof value !== "object") return value;
  if (key === "elements") {
    if (!["text", "shape", "chart", "table"].includes(value.type))
      throw new Error("unsupportedSite");
    key = value.type;
  }
  if (!Object.hasOwn(fields, key)) return undefined;
  const result = {};
  for (const name of fields[key].split(" ")) {
    if (Object.hasOwn(value, name)) result[name] = drawing(value[name], name);
  }
  return result;
}

export function publicDeck(doc) {
  const byId = new Map(doc.slides.map((s) => [s.id, s]));
  const visible = new Set(doc.slides.filter((s) => !s.hidden && !s.stateOf));
  if (!visible.size) throw new Error("noSlides");
  // Include a state only if a visible slide links to it and its parent is visible.
  for (const slide of visible) {
    for (const el of slide.elements) {
      const target = byId.get(el.link);
      if (target?.stateOf && !target.hidden && visible.has(byId.get(target.stateOf)))
        visible.add(target);
    }
  }
  const deck = drawing({ ...doc, slides: doc.slides.filter((s) => visible.has(s)) }, "deck");
  for (const slide of deck.slides) {
    const tables = new Set(slide.elements.filter((el) => el.type === "table").map((el) => el.id));
    for (const el of slide.elements) {
      // Bento resolves fields at render time. Without a public field resolver, we cannot
      // tell which private properties are needed; never send the whole metadata object.
      if (doc.meta && el.type === "text" && el.html?.includes("{{")) throw new Error("siteFields");
      const id = el.source?.tableId;
      if (typeof id !== "string" || !tables.has(id)) delete el.source;
      if (!visible.has(byId.get(el.link))) delete el.link;
    }
  }
  return deck;
}

const files = [
  "app.js",
  "bridge.js",
  "browser-copy.js",
  "conversation.js",
  "conversation-view.js",
  "conversation.css",
  "deck-files.js",
  "deck-files.css",
  "file-menu.js",
  "model-choice.js",
  "powerpoint.js",
  "strings.js",
  "sync.js",
  "template-picker.js",
  "templates.js",
  "vendor/pptxgen-4.0.1.bundle.js",
  "vendor/LICENSE-pptxgen.txt",
  "vendor/LICENSE-jszip.txt",
  "vendor/LICENSE-bento.txt",
];

async function resource(name) {
  const response = await fetch(name, { redirect: "error" });
  if (!response.ok) throw new Error("transferFailed");
  return response.text();
}

export async function siteArchive(doc, runtime) {
  const deck = publicDeck(doc);
  await loadPowerPoint(); // The existing PowerPoint bundle also supplies JSZip.
  const zip = new window.JSZip();
  // Never serialize the live editor DOM. A fresh page still has the host's injected scripts
  // and UI runtime, so retain only the app's own head elements.
  const page = new DOMParser().parseFromString(await resource("index.html"), "text/html");
  page.head.replaceChildren(
    ...page.head.querySelectorAll(
      'meta[charset], meta[name="viewport"], title, link[rel="stylesheet"]:not([data-penguin-ui]), script[src="./app.js"]',
    ),
  );
  // One URL per publication, shared by the browser cache and the visitor's draft.
  page.documentElement.dataset.deck = `./deck.bento.json?v=${editorToken()}`;
  zip.file("index.html", "<!doctype html>\n" + page.documentElement.outerHTML);
  zip.file("deck.bento.json", JSON.stringify(deck));
  zip.file("workbench-ui.css", await resource("/workbench-ui.css"));
  zip.file(
    "style.css",
    (await resource("style.css")).replace('"/workbench-ui.css"', '"./workbench-ui.css"'),
  );
  await Promise.all([...files, runtime].map(async (name) => zip.file(name, await resource(name))));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
