// Bento uses pixels on a fixed canvas. PowerPoint uses inches and point sizes.
const unit = (px) => px / 96;
const color = (value, fallback) => (/^#[\da-f]{6}$/i.test(value) ? value.slice(1) : fallback);
const font = (family) =>
  family
    ?.split(",")[0]
    .replace(/["']/g, "")
    .replace(/system-ui|sans-serif/i, "Aptos") || "Aptos";
const content = (html) => {
  const t = document.createElement("template");
  t.innerHTML = String(html ?? "");
  return t.content;
};
// The elements a slide draws on lines of their own, as the Bento editor writes them.
const BLOCKS = ["div", "p", "ul", "ol", "li", "h1", "h2"];
/**
 * A text element's HTML as PptxGenJS runs. The last run of every line but the final one carries
 * `breakLine`, which is what starts a new paragraph in the file: a "\n" run stays inside one.
 * The lines of one list item share a paragraph, since each paragraph takes a bullet of its own,
 * and the item's first run alone carries it, because the library starts a paragraph at each.
 */
function textRuns(html) {
  const lines = [];
  let line = [];
  let item = null;
  const add = (text, style, within) => {
    if (line.length === 0) {
      const { bullet, ...first } = style;
      const marked = bullet && within !== null && !within.marked;
      const continued = within !== null && within === item;
      line.push({
        text,
        options: {
          ...first,
          ...(marked && { bullet }),
          ...(continued && { softBreakBefore: true }),
        },
      });
      if (marked) within.marked = true;
      item = within;
    } else {
      const { bullet: _, ...rest } = style;
      line.push({ text, options: rest });
    }
  };
  const endLine = () => {
    lines.push(line);
    line = [];
  };
  function visit(node, style, within) {
    if (node.nodeType === Node.TEXT_NODE) {
      // As on the slide, a line break in the markup is a space, and none starts a line.
      const text = node.nodeValue.replace(/[ \t\r\n]+/g, " ");
      const shown = line.length === 0 ? text.replace(/^ /, "") : text;
      if (shown !== "") add(shown, style, within);
      return;
    }
    if (node.localName === "br") {
      if (line.length === 0) add("", style, within);
      endLine();
      return;
    }
    if (["script", "style"].includes(node.localName)) return;
    const block = BLOCKS.includes(node.localName);
    if (block && line.length > 0) endLine();
    const next = { ...style };
    if (node.localName === "ul") next.bullet = true;
    if (node.localName === "ol") next.bullet = { type: "number" };
    const inside = node.localName === "li" ? { marked: false } : within;
    if (["b", "strong"].includes(node.localName)) next.bold = true;
    if (["em", "i"].includes(node.localName)) next.italic = true;
    if (node.localName === "u") next.underline = true;
    for (const child of node.childNodes) visit(child, next, inside);
    if (block && line.length > 0) endLine();
  }
  visit(content(html), {}, null);
  if (line.length > 0) endLine();
  lines.slice(0, -1).forEach((ended, index) => {
    if (!lines[index + 1][0].options.softBreakBefore) ended.at(-1).options.breakLine = true;
  });
  return lines.flat();
}
const asset = (value, doc) =>
  String(value ?? "").startsWith("asset:") ? doc.assets?.[value.slice(6)] : value;
let vendor;
async function library() {
  if (!vendor)
    vendor = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./vendor/pptxgen-4.0.1.bundle.js";
      script.onload = () => resolve(window.PptxGenJS);
      script.onerror = () => {
        vendor = null;
        script.remove();
        reject(new Error("PptxGenJS"));
      };
      document.head.append(script);
    });
  return vendor;
}
function addElement(ppt, slide, e, doc) {
  const box = {
    x: unit(e.x || 0),
    y: unit(e.y || 0),
    w: unit(e.w),
    h: unit(e.h),
    rotate: (e.rotation || 0) % 360,
  };
  const transparency = Math.round((1 - (e.opacity ?? 1)) * 100);
  const theme = doc.theme || {};
  if (e.type === "text") {
    slide.addText(textRuns(e.html), {
      ...box,
      margin: 0,
      breakLine: false,
      align: e.align,
      valign: e.valign === "middle" ? "mid" : e.valign || "top",
      fontFace: font(e.fontFamily || theme.fontFamily),
      fontSize: (e.fontSize || 24) * 0.75,
      bold: Number(e.fontWeight) >= 600,
      color: color(e.color, color(theme.color, "222222")),
      transparency,
    });
  } else if (e.type === "shape" && e.shape !== "path") {
    const shape = {
      rect: e.radius ? "roundRect" : "rect",
      ellipse: "ellipse",
      triangle: "triangle",
      arrow: "rightArrow",
      line: "line",
    }[e.shape || "rect"];
    if (!shape) return false;
    const fill = color(e.fillGradient?.stops?.[0]?.color || e.fill);
    const stroke = color(e.stroke, e.shape === "line" ? fill : undefined);
    slide.addShape(ppt.ShapeType[shape], {
      ...box,
      fill: fill ? { color: fill, transparency } : { transparency: 100 },
      line: stroke
        ? { color: stroke, width: (e.strokeWidth || 1) * 0.75, transparency }
        : { transparency: 100 },
    });
  } else if (e.type === "table") {
    const style = e.style || {};
    const rows = e.rows.map((r, index) =>
      r.cells.map((c) => ({
        text: textRuns(c.html),
        options: {
          align: c.align,
          bold: c.bold || (e.header && index === 0),
          color: color(
            c.color,
            index === 0 && e.header ? color(style.headerColor) : color(style.color),
          ),
          fill: {
            color: color(
              c.bg,
              index === 0 && e.header ? color(style.headerBg, "EAEAEA") : "FFFFFF",
            ),
          },
        },
      })),
    );
    slide.addTable(rows, {
      ...box,
      margin: 0.05,
      fontSize: (style.fontSize || 20) * 0.75,
      border: { type: "solid", color: color(style.borderColor, "CCCCCC"), pt: 1 },
      autoPage: false,
    });
  } else if (e.type === "chart") {
    const opt = e.option || {},
      series = opt.series || [];
    const groups = series.map((s) => {
      const data = s.data || [];
      const values = data.map((v) =>
        Number((typeof v === "object" && v !== null ? v.value : v) ?? 0),
      );
      const axis =
        (Array.isArray(opt.xAxis) ? opt.xAxis[0] : opt.xAxis)?.data ||
        (Array.isArray(opt.yAxis) ? opt.yAxis[0] : opt.yAxis)?.data;
      const labels = axis || data.map((v, i) => v?.name || String(i + 1));
      const type = { line: "line", bar: "bar", pie: "pie", scatter: "scatter", radar: "radar" }[
        s.type || e.preset
      ];
      if (!type || values.some((v) => !Number.isFinite(v))) return null;
      return {
        type,
        data: [{ name: s.name || "", labels, values }],
        options: { chartColors: [color(s.itemStyle?.color, color(theme.accent, "356B69"))] },
      };
    });
    if (!groups.length || groups.includes(null)) return false;
    slide.addChart(groups, {
      ...box,
      barDir: opt.yAxis?.type === "category" ? "bar" : "col",
      showLegend: !!opt.legend,
      showTitle: false,
      showCatName: false,
      catAxisLabelColor: color(opt.xAxis?.axisLabel?.color, "444444"),
      valAxisLabelColor: color(opt.yAxis?.axisLabel?.color, "444444"),
    });
  } else if (e.type === "image" || e.type === "svg" || e.type === "shape") {
    let data = asset(e.src || e.asset, doc);
    if (e.type === "svg" && doc.assets?.[e.asset]) data = doc.assets[e.asset];
    let markup = e.type === "svg" ? e.markup : null;
    if (e.type === "shape") {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", (e.pathBox || [0, 0, e.w, e.h]).join(" "));
      svg.setAttribute("xmlns", svg.namespaceURI);
      const path = document.createElementNS(svg.namespaceURI, "path");
      path.setAttribute("d", e.d || "");
      path.setAttribute("fill", e.fill || "none");
      path.setAttribute("stroke", e.stroke || "none");
      path.setAttribute("stroke-width", e.strokeWidth || 1);
      svg.append(path);
      markup = svg.outerHTML;
    }
    if (markup)
      data =
        "data:image/svg+xml;base64," +
        btoa(Array.from(new TextEncoder().encode(markup), (v) => String.fromCharCode(v)).join(""));
    if (!/^data:image\/(?:png|jpe?g|gif|svg\+xml);base64,/i.test(data)) return false;
    slide.addImage({ ...box, data, transparency });
  } else return false;
  return true;
}
export async function exportPowerPoint(doc) {
  const Constructor = await library();
  const ppt = new Constructor(),
    size = doc.size || { width: 1280, height: 720 };
  ppt.defineLayout({ name: "Bento", width: unit(size.width), height: unit(size.height) });
  ppt.layout = "Bento";
  ppt.title = doc.title;
  for (const s of doc.slides) {
    const slide = ppt.addSlide();
    slide.hidden = Boolean(s.hidden);
    slide.background = { color: color(s.background, color(doc.theme?.background, "FFFFFF")) };
    if (s.notes) slide.addNotes(s.notes);
    for (const e of s.elements || [])
      if (!addElement(ppt, slide, e, doc)) throw new Error("unsupportedPowerPoint");
  }
  return ppt.write({ outputType: "blob", compression: true });
}
