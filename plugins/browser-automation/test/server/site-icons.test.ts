/**
 * The start page's site icons (src/server/site-icons.ts), asked of a real HTTP site on loopback
 * and kept in a scratch directory.
 *
 * - Given a site whose page declares its icons, the best one is taken: a raster icon of 32px or
 *   more before /favicon.ico, /favicon.ico before an apple-touch-icon, and neither a mask icon nor
 *   a dark-scheme-only icon at all.
 * - Given a page that declares none, /favicon.ico is taken; links resolve against where a
 *   redirect landed.
 * - Only bytes that are an image are taken, whatever the Content-Type says.
 * - A kept icon is answered from disk, across a restart, without asking the site again while it
 *   is fresh; once old it is still answered at once while the site is asked again, and stays if
 *   the site gives nothing.
 * - A site that gave nothing is left alone for an hour; requests while a site is being asked
 *   share the one lookup.
 */
import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SITE_ICON_FRESH_MS,
  SITE_ICON_RETRY_MS,
  SiteIconStore,
  iconCandidates,
} from "../../src/server/site-icons.js";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = (tag: string) => Buffer.concat([PNG_SIGNATURE, Buffer.from(tag)]);
const ico = (tag: string) => Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0]), Buffer.from(tag)]);

interface Answer {
  status?: number;
  type?: string;
  body?: string | Buffer;
  location?: string;
}

interface FixtureSite {
  origin: string;
  /** Every path asked, in order. */
  hits: string[];
  /** Replaces what the site answers. */
  answers: Record<string, Answer>;
}

const servers: http.Server[] = [];
let dir: string;
let clock: number;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-site-icons-"));
  clock = Date.UTC(2026, 11, 11);
});
afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
  await fs.rm(dir, { recursive: true, force: true });
});

/** A site on loopback answering `answers` by path, 404 for anything else. */
async function fixtureSite(answers: Record<string, Answer>): Promise<FixtureSite> {
  const site: FixtureSite = { origin: "", hits: [], answers };
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url ?? "/", "http://fixture.invalid").pathname;
    site.hits.push(pathname);
    const answer = site.answers[pathname];
    if (answer === undefined) {
      res.writeHead(404, { "content-type": "text/plain" }).end("not found");
      return;
    }
    res
      .writeHead(answer.status ?? 200, {
        "content-type": answer.type ?? "application/octet-stream",
        ...(answer.location !== undefined ? { location: answer.location } : {}),
      })
      .end(answer.body ?? "");
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  site.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return site;
}

const page = (head: string): Answer => ({
  type: "text/html; charset=utf-8",
  body: `<!doctype html><html><head><title>Fixture</title>${head}</head><body></body></html>`,
});

const store = () => new SiteIconStore(dir, { now: () => clock, requestTimeoutMs: 2_000 });

describe("which icon a site gives", () => {
  it("prefers a declared raster icon of 32px or more, then /favicon.ico, then an apple-touch-icon", () => {
    const html = `
      <link rel="apple-touch-icon" href="/touch.png">
      <link rel="icon" href="/tiny.png" sizes="16x16">
      <link rel="mask-icon" href="/pinned.svg" color="#000">
      <link rel="icon" href="/dark.png" media="(prefers-color-scheme: dark)">
      <link rel="icon" type="image/svg+xml" href="/scalable.svg">
      <link rel="icon" href="/big.png" sizes="192x192">
      <link rel="shortcut icon" href="/sized.png?v=1&amp;w=64" sizes="64x64">`;
    expect(iconCandidates(html, "https://site.example/")).toEqual([
      "https://site.example/sized.png?v=1&w=64",
      "https://site.example/big.png",
      "https://site.example/favicon.ico",
      "https://site.example/touch.png",
      "https://site.example/tiny.png",
      "https://site.example/scalable.svg",
    ]);
  });

  it("takes the icon the site's page declares", async () => {
    const site = await fixtureSite({
      "/": page('<link rel="icon" href="/static/site.png" sizes="32x32">'),
      "/static/site.png": { type: "image/png", body: png("declared") },
      "/favicon.ico": { type: "image/x-icon", body: ico("fallback") },
    });
    const icon = await store().icon(`${site.origin}/`);
    expect(icon).toEqual({ bytes: png("declared"), contentType: "image/png" });
    expect(site.hits).not.toContain("/favicon.ico");
  });

  it("falls back to /favicon.ico when the page declares none", async () => {
    const site = await fixtureSite({
      "/": page(""),
      "/favicon.ico": { type: "image/vnd.microsoft.icon", body: ico("plain") },
    });
    expect(await store().icon(`${site.origin}/`)).toEqual({
      bytes: ico("plain"),
      contentType: "image/x-icon",
    });
  });

  it("resolves the page's icon links against where its redirect landed", async () => {
    const site = await fixtureSite({
      "/": { status: 302, location: "/home/" },
      "/home/": page('<link rel="icon" href="icon.png">'),
      "/home/icon.png": { type: "image/png", body: png("landed") },
    });
    expect((await store().icon(`${site.origin}/`))?.bytes).toEqual(png("landed"));
  });

  it("takes nothing that is not an image, whatever its Content-Type says", async () => {
    const site = await fixtureSite({
      "/": page('<link rel="icon" href="/fake.png">'),
      "/fake.png": { type: "image/png", body: "<html>a login wall</html>" },
    });
    expect(await store().icon(`${site.origin}/`)).toBeNull();
  });
});

describe("keeping a site's icon", () => {
  it("answers a fresh icon from disk, across a restart, without asking the site again", async () => {
    const site = await fixtureSite({
      "/": page(""),
      "/favicon.ico": { type: "image/x-icon", body: ico("kept") },
    });
    await store().icon(`${site.origin}/`);
    const asked = site.hits.length;

    clock += SITE_ICON_FRESH_MS - 1;
    expect((await store().icon(`${site.origin}/`))?.bytes).toEqual(ico("kept"));
    expect(site.hits).toHaveLength(asked);
  });

  it("answers an old icon at once, asks the site again, and keeps the old one if the site gives nothing", async () => {
    const site = await fixtureSite({
      "/": page(""),
      "/favicon.ico": { type: "image/x-icon", body: ico("old") },
    });
    await store().icon(`${site.origin}/`);
    const asked = site.hits.length;
    site.answers = {};

    clock += SITE_ICON_FRESH_MS + 1;
    const later = store();
    expect((await later.icon(`${site.origin}/`))?.bytes).toEqual(ico("old"));
    await later.settle();
    expect(site.hits.length).toBeGreaterThan(asked);
    expect((await later.icon(`${site.origin}/`))?.bytes).toEqual(ico("old"));
  });

  it("replaces an old icon with the one the site gives now", async () => {
    const site = await fixtureSite({
      "/": page(""),
      "/favicon.ico": { type: "image/x-icon", body: ico("old") },
    });
    await store().icon(`${site.origin}/`);
    site.answers["/favicon.ico"] = { type: "image/x-icon", body: ico("new") };

    clock += SITE_ICON_FRESH_MS + 1;
    const later = store();
    await later.icon(`${site.origin}/`);
    await later.settle();
    expect((await store().icon(`${site.origin}/`))?.bytes).toEqual(ico("new"));
  });

  it("leaves a site that gave nothing alone for an hour", async () => {
    const site = await fixtureSite({ "/": page("") });
    const icons = store();
    expect(await icons.icon(`${site.origin}/`)).toBeNull();
    const asked = site.hits.length;

    clock += SITE_ICON_RETRY_MS - 1;
    expect(await icons.icon(`${site.origin}/`)).toBeNull();
    expect(site.hits).toHaveLength(asked);

    site.answers["/favicon.ico"] = { type: "image/x-icon", body: ico("back") };
    clock += 2;
    expect((await icons.icon(`${site.origin}/`))?.bytes).toEqual(ico("back"));
  });

  it("asks a site once for requests that arrive while it is being asked", async () => {
    const site = await fixtureSite({
      "/": page(""),
      "/favicon.ico": { type: "image/x-icon", body: ico("shared") },
    });
    const icons = store();
    const both = await Promise.all([icons.icon(`${site.origin}/`), icons.icon(`${site.origin}/`)]);
    expect(both.map((icon) => icon?.bytes)).toEqual([ico("shared"), ico("shared")]);
    expect(site.hits.filter((hit) => hit === "/")).toHaveLength(1);
  });
});
