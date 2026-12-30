import validate from "./validate.generated.js";

// Bento's prop-option is an unconstrained object. Limit what a chart may disclose;
// the document validator cannot remove private payloads inside this one field.
const axis = ["type", "data", "min", "max", "name", "axisLabel", "axisLine", "splitLine"];
const textStyle = ["color", "fontFamily", "fontSize", "fontWeight", "formatter"];
// prettier-ignore
const chartFields: Record<string, readonly string[]> = {
  option: ["color", "series", "xAxis", "yAxis", "legend", "grid", "tooltip", "textStyle", "dataZoom"],
  dataZoom: ["type", "start", "end"],
  series: ["type", "name", "data", "yAxisIndex", "barWidth", "smooth", "symbol", "symbolSize", "radius", "itemStyle", "lineStyle", "areaStyle", "label"],
  data: ["name", "value", "itemStyle"],
  xAxis: axis, yAxis: axis,
  legend: ["show", "top", "bottom", "left", "right", "data", "textStyle"],
  grid: ["top", "right", "bottom", "left", "containLabel"],
  tooltip: ["show", "trigger", "formatter"],
  textStyle, axisLabel: textStyle,
  axisLine: ["show", "lineStyle"],
  splitLine: ["show", "lineStyle"],
  itemStyle: ["color", "borderRadius", "borderColor", "borderWidth", "opacity"],
  lineStyle: ["color", "width", "type", "opacity"],
  areaStyle: ["color", "opacity"],
  label: ["color", "show", "position", "formatter", "fontSize"],
};

function checkChart(value: unknown, key = "option"): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) return value.forEach((v) => checkChart(v, key));
  for (const [name, v] of Object.entries(value)) {
    if (!chartFields[key]?.includes(name))
      throw new Error(
        "This chart cannot be shared without losing data. Simplify it before publishing.",
      );
    checkChart(v, name);
  }
}

interface Slide {
  id: string;
  stateOf?: string;
  hidden?: boolean;
  elements: {
    id: string;
    type: string;
    link?: string;
    html?: string;
    option?: unknown;
    source?: { tableId?: string };
  }[];
}

interface Deck {
  format: string;
  title: string;
  meta?: unknown;
  slides: Slide[];
}

export function publicDeck(doc: Deck) {
  if (doc.format !== "bento/slides") throw new Error("Open a Bento Slides document.");
  const byId = new Map(doc.slides.map((s) => [s.id, s]));
  const visible = new Set(doc.slides.filter((s) => !s.hidden && !s.stateOf));
  if (!visible.size) throw new Error("This presentation has no visible slides.");
  // Include a state only if a visible slide links to it and its parent is visible.
  for (const slide of visible) {
    for (const el of slide.elements) {
      const target = el.link && byId.get(el.link);
      if (!target || target.hidden || !target.stateOf) continue;
      const parent = byId.get(target.stateOf);
      if (parent && visible.has(parent)) visible.add(target);
    }
  }
  // Only these top-level values are public. Omit assets, metadata, history and notes
  // before copying; the vendored schema handles the drawing fields themselves.
  const pick = (value: object, keys: string[]) =>
    Object.fromEntries(Object.entries(value).filter(([key]) => keys.includes(key)));
  const deck = structuredClone({
    ...pick(doc, ["format", "version", "title", "size", "theme", "present"]),
    slides: doc.slides
      .filter((s) => visible.has(s))
      .map((s) =>
        pick(s, [
          "id",
          "name",
          "background",
          "themeRefs",
          "transition",
          "stateOf",
          "hover",
          "unnumbered",
          "elements",
        ]),
      ),
  }) as unknown as Deck;
  for (const slide of deck.slides) {
    const tables = new Set(slide.elements.filter((el) => el.type === "table").map((el) => el.id));
    for (const el of slide.elements) {
      if (!["text", "shape", "table", "chart"].includes(el.type))
        throw new Error("Only text, shapes, tables and charts can be published.");
      if (el.type === "chart") checkChart(el.option);
      // Bento resolves fields at render time. Without a public field resolver, we cannot
      // tell which private properties are needed; never send the whole metadata object.
      if (doc.meta && el.type === "text" && el.html?.includes("{{"))
        throw new Error("Replace the fields with plain text before publishing.");
      const id = el.source?.tableId;
      if (typeof id !== "string" || !tables.has(id)) delete el.source;
      const target = el.link && byId.get(el.link);
      if (!target || !visible.has(target)) delete el.link;
    }
  }
  if (!validate(deck)) throw new Error("The public slides do not match the Bento schema.");
  return deck;
}
