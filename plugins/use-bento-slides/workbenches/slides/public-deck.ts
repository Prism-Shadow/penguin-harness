/**
 * Public disclosure projection for a saved Bento Slides document.
 *
 * Uses explicit public-field allowlists across document, slide, and element levels so
 * private fields (notes, comments, metadata, internal flags) never leak by default.
 */

interface RawElement {
  id: string;
  type: string;
  link?: string;
  html?: string;
  src?: string;
  poster?: string;
  asset?: string;
  grammarAssetId?: string;
  themeAssetId?: string;
  source?: { tableId?: unknown };
  [key: string]: unknown;
}

interface RawSlide {
  id: string;
  stateOf?: string;
  hidden?: boolean;
  elements?: RawElement[];
  [key: string]: unknown;
}

interface RawDeck {
  format: string;
  title?: string;
  meta?: unknown;
  assets?: Record<string, unknown>;
  fonts?: Array<Record<string, unknown>>;
  slides: RawSlide[];
  [key: string]: unknown;
}

const DOC_KEYS = ["format", "version", "title", "size", "theme", "present"] as const;
const SLIDE_KEYS = [
  "id",
  "name",
  "background",
  "themeRefs",
  "transition",
  "stateOf",
  "hover",
  "unnumbered",
] as const;
const ELEMENT_KEYS = [
  "id",
  "type",
  "name",
  "role",
  "x",
  "y",
  "w",
  "h",
  "z",
  "zIndex",
  "rotation",
  "opacity",
  "blend",
  "blur",
  "shadow",
  "themeRefs",
  "html",
  "text",
  "title",
  "caption",
  "align",
  "valign",
  "color",
  "fontFamily",
  "fontSize",
  "fontStyle",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "padding",
  "shape",
  "fill",
  "fillGradient",
  "stroke",
  "strokeWidth",
  "strokeDasharray",
  "dash",
  "border",
  "borderRadius",
  "cornerRadius",
  "radius",
  "points",
  "lines",
  "from",
  "to",
  "lineStart",
  "lineEnd",
  "src",
  "poster",
  "fit",
  "asset",
  "svg",
  "code",
  "lang",
  "grammarAssetId",
  "themeAssetId",
  "columns",
  "rows",
  "header",
  "items",
  "option",
] as const;

function pick(obj: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

function noteAsset(value: unknown, used: Set<string>): void {
  if (typeof value !== "string") return;
  const parsed = URL.parse(value);
  if (parsed?.protocol === "asset:" && parsed.pathname) used.add(parsed.pathname);
}

function isHttpUrl(value: string): boolean {
  const parsed = URL.parse(value);
  return parsed !== null && (parsed.protocol === "http:" || parsed.protocol === "https:");
}

function hasMetaPlaceholder(html: string, meta: unknown): boolean {
  if (!meta || typeof meta !== "object") return false;
  return Object.keys(meta as Record<string, unknown>).some((key) => html.includes(`{{${key}}}`));
}

export function publicDeck(
  text: string,
): Record<string, unknown> & { title: string; slides: RawSlide[] } {
  const doc = JSON.parse(text.trimStart()) as RawDeck;
  if (!doc || typeof doc !== "object" || doc.format !== "bento/slides" || !Array.isArray(doc.slides)) {
    throw new Error("Open a Bento Slides document.");
  }
  const byId = new Map(doc.slides.map((s) => [s.id, s]));
  const visible = new Set(doc.slides.filter((s) => !s.hidden && !s.stateOf));
  if (!visible.size) throw new Error("This presentation has no visible slides.");

  for (const slide of visible) {
    for (const el of slide.elements ?? []) {
      const target = el.link ? byId.get(el.link) : undefined;
      if (!target || target.hidden || !target.stateOf) continue;
      const parent = byId.get(target.stateOf);
      if (parent && visible.has(parent)) visible.add(target);
    }
  }

  const usedAssets = new Set<string>();
  const projectedSlides: RawSlide[] = [];

  for (const slide of doc.slides) {
    if (!visible.has(slide)) continue;
    const rawElements = slide.elements ?? [];
    const tables = new Set(rawElements.filter((el) => el.type === "table").map((el) => el.id));
    const projectedElements: RawElement[] = [];

    for (const el of rawElements) {
      if (el.type === "text" && typeof el.html === "string" && hasMetaPlaceholder(el.html, doc.meta)) {
        throw new Error("Replace the fields with plain text before publishing.");
      }
      const next = pick(el, ELEMENT_KEYS) as RawElement;

      if (typeof el.link === "string") {
        const target = byId.get(el.link);
        if (isHttpUrl(el.link) || (target && visible.has(target))) {
          next.link = el.link;
        }
      }
      const tableId = el.source?.tableId;
      if (el.type === "chart" && typeof tableId === "string" && tables.has(tableId)) {
        next.source = { tableId };
      }

      noteAsset(next.src, usedAssets);
      noteAsset(next.poster, usedAssets);
      if (typeof next.asset === "string") usedAssets.add(next.asset);
      if (typeof next.grammarAssetId === "string") usedAssets.add(next.grammarAssetId);
      if (typeof next.themeAssetId === "string") usedAssets.add(next.themeAssetId);

      projectedElements.push(next);
    }

    projectedSlides.push({
      ...pick(slide, SLIDE_KEYS),
      elements: projectedElements,
    } as RawSlide);
  }

  const out = pick(doc, DOC_KEYS) as Record<string, unknown> & {
    title: string;
    slides: RawSlide[];
  };
  if (Array.isArray(doc.fonts) && doc.fonts.length > 0) {
    out.fonts = doc.fonts.map((f) => {
      noteAsset(f.asset, usedAssets);
      return pick(f, ["family", "asset", "style", "weight"]);
    });
  }
  if (doc.assets && typeof doc.assets === "object" && usedAssets.size > 0) {
    const publicAssets: Record<string, unknown> = {};
    for (const key of usedAssets) {
      if (Object.prototype.hasOwnProperty.call(doc.assets, key)) {
        publicAssets[key] = doc.assets[key];
      }
    }
    if (Object.keys(publicAssets).length > 0) out.assets = publicAssets;
  }
  out.slides = projectedSlides;
  return out;
}
