/**
 * The start page's site icons: each site's own icon, read from the site itself and kept under
 * `<root>/builtin-browser/site-icons/`, so the page can draw it without the site being asked
 * every time it opens.
 *
 * Where an icon comes from: the site's home page, trying the icons it declares
 * (`<link rel="icon">`, `shortcut icon`, `apple-touch-icon`) best first, with `/favicon.ico` in
 * among them; see `iconCandidates` for the order. An answer is taken only when its bytes are an
 * image (PNG, ICO, GIF, JPEG, WebP, SVG) — whatever its Content-Type claims — and it is no
 * larger than an icon has any reason to be. Nothing else is asked: no third-party favicon
 * service, only the site's page and the icon addresses that page names. The requests go through
 * the process's fetch, which the server routes through the admin's proxy settings.
 *
 * Keeping: a site's icon is answered from disk while it is fresh (SITE_ICON_FRESH_MS). Past
 * that it is still answered at once, and the site is asked again in the background; a site that
 * gives nothing new keeps its old icon. A site that gave nothing is not asked again for
 * SITE_ICON_RETRY_MS. Requests for one site while it is being asked share that one lookup.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { atomicWriteFile } from "@prismshadow/penguin-core/plugin";

/** How long a kept icon is answered without asking the site again. */
export const SITE_ICON_FRESH_MS = 7 * 24 * 60 * 60_000;
/** How long a site that gave no icon is left alone. */
export const SITE_ICON_RETRY_MS = 60 * 60_000;
/** The most of a home page read for its icon links: they are in its head. */
const PAGE_MAX_BYTES = 512 * 1024;
/** The largest icon taken. */
const ICON_MAX_BYTES = 256 * 1024;
/** Each request's limit, and the whole lookup's. */
const REQUEST_TIMEOUT_MS = 8_000;
const LOOKUP_TIMEOUT_MS = 20_000;
/** The most icon addresses tried for one site. */
const MAX_CANDIDATES = 6;

export interface SiteIcon {
  bytes: Buffer;
  contentType: string;
}

/** What is kept beside an icon's bytes. */
interface KeptMeta {
  origin: string;
  contentType: string;
  fetchedAt: number;
  /** Where the icon was read from. */
  source: string;
}

export function siteIconDir(root: string): string {
  return path.join(root, "builtin-browser", "site-icons");
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The image type `bytes` are, read from the bytes themselves; null when they are no image taken here. */
export function imageType(bytes: Buffer): string | null {
  const ascii = (from: number, to: number) => bytes.subarray(from, to).toString("latin1");
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG)) return "image/png";
  // An icon directory (type 1) with at least one image; a cursor (type 2) is not an icon.
  if (bytes.length >= 6 && bytes.readUInt16LE(0) === 0 && bytes.readUInt16LE(2) === 1) {
    return bytes.readUInt16LE(4) > 0 ? "image/x-icon" : null;
  }
  if (bytes.length >= 6 && (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a")) {
    return "image/gif";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  // SVG: text whose first element is <svg>, after an optional BOM, XML declaration, comments
  // and doctype.
  const head = bytes.subarray(0, 2048).toString("utf8").replace(/^﻿/, "");
  const svg =
    /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i;
  return svg.test(head) ? "image/svg+xml" : null;
}

/** The attributes of one start tag, names lower-cased, values unquoted. */
function attributesOf(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const body = tag.replace(/^<[a-z]+/i, "").replace(/\/?>$/, "");
  for (const m of body.matchAll(/([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    attrs[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  }
  return attrs;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** An attribute value with its character references resolved (an href's `&amp;`). */
function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === "#") {
      const code =
        ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : whole;
    }
    return ENTITIES[ref.toLowerCase()] ?? whole;
  });
}

/** The largest edge a `sizes` attribute names; null for none or `any`. */
function largestSize(sizes: string | undefined): number | null {
  let largest: number | null = null;
  for (const m of (sizes ?? "").matchAll(/(\d+)\s*x\s*(\d+)/gi)) {
    const edge = Math.max(Number(m[1]), Number(m[2]));
    largest = largest === null ? edge : Math.max(largest, edge);
  }
  return largest;
}

/**
 * The icon addresses to try for a site whose home page is `html` (read from `pageUrl`), best
 * first:
 *
 * 1. a raster icon declared at 32px or larger, the size nearest 64 first (it is drawn at 24px,
 *    sharp at 2x);
 * 2. a raster icon declared without a size, in page order;
 * 3. `/favicon.ico`, which most sites serve whether or not they declare it;
 * 4. an `apple-touch-icon` — large, but drawn on its own opaque square;
 * 5. a raster icon declared smaller than 32px;
 * 6. an SVG icon, last: many draw in the page's colour scheme, which the start page's white
 *    plate cannot follow.
 *
 * A mask icon (Safari's pinned-tab silhouette, `rel="mask-icon"` or a `mask` attribute) and one
 * for the dark scheme only are not the site's picture on a light plate, and are left out.
 */
export function iconCandidates(html: string, pageUrl: string): string[] {
  const ranked: { url: string; rank: number; order: number }[] = [];
  let order = 0;
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const attrs = attributesOf(m[0]);
    const rel = (attrs.rel ?? "").toLowerCase().split(/\s+/);
    const touch = rel.includes("apple-touch-icon") || rel.includes("apple-touch-icon-precomposed");
    if (!rel.includes("icon") && !touch) continue;
    if (rel.includes("mask-icon") || "mask" in attrs) continue;
    if (/prefers-color-scheme\s*:\s*dark/i.test(attrs.media ?? "")) continue;
    const href = decodeEntities((attrs.href ?? "").trim());
    if (href === "") continue;
    let url: URL;
    try {
      url = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "data:") continue;
    const svg =
      (attrs.type ?? "").toLowerCase() === "image/svg+xml" ||
      /\.svg$/i.test(url.pathname) ||
      /^data:image\/svg/i.test(url.href);
    const size = largestSize(attrs.sizes);
    let rank: number;
    if (touch) rank = 4_000;
    else if (svg) rank = 6_000;
    else if (size === null) rank = 2_000;
    else if (size >= 32) rank = 1_000 + Math.min(999, Math.abs(size - 64));
    else rank = 5_000 + (32 - size);
    ranked.push({ url: url.href, rank, order: order++ });
  }
  ranked.push({ url: new URL("/favicon.ico", pageUrl).href, rank: 3_000, order: order++ });
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const { url } of ranked) {
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
    if (urls.length === MAX_CANDIDATES) break;
  }
  return urls;
}

/** A `data:` URL's bytes; null when it is not one this can read. */
function dataUrlBytes(url: string): Buffer | null {
  const m = /^data:([^,]*?)(;base64)?,(.*)$/is.exec(url);
  if (m === null) return null;
  try {
    return m[2] ? Buffer.from(m[3]!, "base64") : Buffer.from(decodeURIComponent(m[3]!), "utf8");
  } catch {
    return null;
  }
}

export interface SiteIconStoreOptions {
  now?: () => number;
  log?: (line: string) => void;
  /** The fetch to ask sites with (tests); the process's own by default. */
  fetch?: typeof fetch;
  /** Each request's limit (tests). */
  requestTimeoutMs?: number;
}

export class SiteIconStore {
  private readonly now: () => number;
  private readonly log: (line: string) => void;
  private readonly fetchFn: typeof fetch;
  private readonly requestTimeoutMs: number;
  /** When a site last gave nothing, by origin. */
  private readonly misses = new Map<string, number>();
  /** The lookup under way for a site, by origin. */
  private readonly lookups = new Map<string, Promise<SiteIcon | null>>();

  constructor(
    private readonly dir: string,
    opts: SiteIconStoreOptions = {},
  ) {
    this.now = opts.now ?? Date.now;
    this.log = opts.log ?? (() => {});
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.requestTimeoutMs = opts.requestTimeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  /**
   * The icon of the site whose home page is `siteUrl`: the one kept, else the one the site gives
   * now; null when there is none to be had.
   */
  async icon(siteUrl: string): Promise<SiteIcon | null> {
    const origin = new URL(siteUrl).origin;
    const kept = await this.read(origin);
    const now = this.now();
    if (kept !== null && now - kept.meta.fetchedAt < SITE_ICON_FRESH_MS) return kept.icon;
    const missedAt = this.misses.get(origin);
    if (missedAt !== undefined && now - missedAt < SITE_ICON_RETRY_MS) return kept?.icon ?? null;
    const lookup = this.lookup(origin, siteUrl);
    if (kept !== null) {
      // A stale icon is still the site's: answered now, replaced once the site gives a new one.
      void lookup;
      return kept.icon;
    }
    return lookup;
  }

  /** Waits for any lookup under way (tests, shutdown). */
  async settle(): Promise<void> {
    await Promise.all([...this.lookups.values()]);
  }

  private lookup(origin: string, siteUrl: string): Promise<SiteIcon | null> {
    const running = this.lookups.get(origin);
    if (running !== undefined) return running;
    const lookup = this.ask(origin, siteUrl)
      .catch((err: unknown) => {
        this.log(`[site-icons] ${origin}: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      })
      .then((found) => {
        if (found === null) this.misses.set(origin, this.now());
        else this.misses.delete(origin);
        return found;
      })
      .finally(() => this.lookups.delete(origin));
    this.lookups.set(origin, lookup);
    return lookup;
  }

  /** Reads the site's page, tries its icons best first, and keeps the first image. */
  private async ask(origin: string, siteUrl: string): Promise<SiteIcon | null> {
    const deadline = AbortSignal.timeout(LOOKUP_TIMEOUT_MS);
    const page = await this.get(siteUrl, "text/html,application/xhtml+xml", PAGE_MAX_BYTES, {
      truncate: true,
      deadline,
    });
    // A page that does not answer still leaves /favicon.ico to try.
    const html = page === null ? "" : page.bytes.toString("utf8");
    for (const candidate of iconCandidates(html, page?.url ?? siteUrl)) {
      if (deadline.aborted) break;
      const bytes = candidate.startsWith("data:")
        ? dataUrlBytes(candidate)
        : ((await this.get(candidate, "image/*", ICON_MAX_BYTES, { truncate: false, deadline }))
            ?.bytes ?? null);
      if (bytes === null || bytes.length === 0 || bytes.length > ICON_MAX_BYTES) continue;
      const contentType = imageType(bytes);
      if (contentType === null) continue;
      const source = candidate.startsWith("data:") ? "data:" : candidate;
      await this.write(origin, bytes, { origin, contentType, fetchedAt: this.now(), source });
      return { bytes, contentType };
    }
    this.log(`[site-icons] ${origin}: no icon found`);
    return null;
  }

  /**
   * GETs `url`, reading at most `maxBytes` of the body: past that a page is cut (`truncate`) and
   * anything else refused. Null for a failed request or a non-2xx answer.
   */
  private async get(
    url: string,
    accept: string,
    maxBytes: number,
    opts: { truncate: boolean; deadline: AbortSignal },
  ): Promise<{ bytes: Buffer; url: string } | null> {
    const signal = AbortSignal.any([opts.deadline, AbortSignal.timeout(this.requestTimeoutMs)]);
    let res: Response;
    try {
      res = await this.fetchFn(url, { headers: { accept }, redirect: "follow", signal });
    } catch {
      return null;
    }
    const body = res.body;
    if (!res.ok || body === null) {
      await body?.cancel().catch(() => undefined);
      return null;
    }
    const declared = Number(res.headers.get("content-length"));
    if (!opts.truncate && Number.isFinite(declared) && declared > maxBytes) {
      await body.cancel().catch(() => undefined);
      return null;
    }
    const reader = body.getReader();
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          if (!opts.truncate) return null;
          chunks.push(Buffer.from(value.subarray(0, value.byteLength - (total - maxBytes))));
          break;
        }
        chunks.push(Buffer.from(value));
      }
    } catch {
      return null;
    }
    return { bytes: Buffer.concat(chunks), url: res.url || url };
  }

  private base(origin: string): string {
    const key = createHash("sha256").update(origin).digest("hex").slice(0, 32);
    return path.join(this.dir, key);
  }

  private async read(origin: string): Promise<{ icon: SiteIcon; meta: KeptMeta } | null> {
    const base = this.base(origin);
    try {
      const meta = JSON.parse(await fs.readFile(`${base}.json`, "utf8")) as Partial<KeptMeta>;
      if (
        meta.origin !== origin ||
        typeof meta.contentType !== "string" ||
        typeof meta.fetchedAt !== "number"
      ) {
        return null;
      }
      const bytes = await fs.readFile(`${base}.icon`);
      if (imageType(bytes) !== meta.contentType) return null;
      return {
        icon: { bytes, contentType: meta.contentType },
        meta: meta as KeptMeta,
      };
    } catch {
      return null;
    }
  }

  private async write(origin: string, bytes: Buffer, meta: KeptMeta): Promise<void> {
    const base = this.base(origin);
    try {
      await fs.mkdir(this.dir, { recursive: true });
      // The bytes first: a meta file only ever names bytes already on disk.
      await atomicWriteFile(`${base}.icon`, bytes);
      await atomicWriteFile(`${base}.json`, `${JSON.stringify(meta)}\n`);
    } catch (err) {
      // Not kept, still answered: the next request asks the site again.
      this.log(
        `[site-icons] could not keep ${origin}'s icon: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
