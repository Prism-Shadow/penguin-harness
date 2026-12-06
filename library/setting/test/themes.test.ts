/**
 * Theme packs over the routes this package owns (PRFC-0026 「路由」), mounted standalone: a
 * real {@link ThemeStore} over a temp data root, against a fixture served build whose base
 * pack's sources stand in for the Web App build's, with the announcement recorded instead of
 * broadcast.
 *
 * - Given a member, they list the packs, load a pack's files and export it, and every write
 *   they try is refused `403 admin_required` without touching the store.
 * - Given an admin's import, it answers the pack with its stylesheet's address, serves that
 *   stylesheet and its drawing with the served-file headers, and announces the change.
 * - Given an id already installed, an import is `409 theme_exists` and changes nothing; with
 *   `replace=1` it replaces the pack at a new version, and one upload is kept.
 * - Given a built-in pack's id, an import is `400 theme_id_reserved` and a removal
 *   `400 theme_builtin`; an id nothing installed is `404`, on removal and on export.
 * - Given a pack the grammar refuses — a non-zip body, an entry out of the pack's folder, an
 *   id no pack may take, a rule-breaking `!important` — the import is `400 theme_invalid`
 *   naming the file, line, column and reason, and nothing is stored.
 * - Given a pack for a newer theme API, `422`; an upload past 16 MiB, `413`; a build carrying
 *   no pack sources to check against, `503`.
 * - Given a path the pack's installed.json does not list — its manifest, its readme, its
 *   record, or a way out of its folder — the files route answers `404`.
 * - Given an installed pack exported and imported again, the stored files are identical, and
 *   so are they when the kept upload is gone and the export zips what is stored.
 *
 * The served build's layer-order contract, the shipped Frost pack, the clean baseline's rule
 * table (the UI package's port) and the announcement's ride on the events channel are the
 * server's assembly; their cases stay with the server suite
 * (packages/server/test/themes.test.ts), which boots the real build.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { writePackArchive } from "@prismshadow/penguin-theme-pack";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import { ThemeStore } from "../src/theme-store.js";
import { themeRoutes } from "../src/themes-routes.js";
import type { ThemePackImportResponse, ThemePacksResponse } from "../src/types.js";
import { asUser, makeTempRoot, removeTempRoot, userRow } from "./helpers.js";

const text = (value: string) => new TextEncoder().encode(value);

/** A small pack's manifest, the template the scenarios' packs are made from. */
const PACK_MANIFEST = {
  api: 1,
  id: "modern",
  names: { zh: "白领", en: "Frost" },
  version: "1.0.0",
  base: "modern",
  modes: ["light", "dark"],
  swatches: {
    light: { canvas: "#fafafa", ink: "#232527", accent: "#232527" },
    dark: { canvas: "#1b1c1e", ink: "#e4e4e5", accent: "#f5f5f6" },
  },
  accent: { own: { light: "#232527", dark: "#f5f5f6" }, presets: [] },
  fonts: {
    sans: "MiSans",
    ui: "MiSans",
    mono: "JetBrains Mono Variable",
    cjk: "MiSans",
    display: "MiSans",
  },
};

/** The base pack's manifest, as the fixture build carries it. */
const BASE_MANIFEST = {
  ...PACK_MANIFEST,
  names: { zh: "基础", en: "Base" },
};

/** The base pack's tokens, the contract's `--ui-*` names a pack may set. */
const BASE_TOKENS =
  ":root { --ui-canvas: #fafafa; --ui-ink: #232527; --ui-accent: #232527; }\n" +
  ":root.dark { --ui-canvas: #1b1c1e; --ui-ink: #e4e4e5; --ui-accent: #f5f5f6; }\n";

/**
 * The app's compiled stylesheet, in the shape a build leaves it: Tailwind's layers first, then
 * the theme's four, in the order theme.css names them.
 */
const APP_SHEET =
  "/*! tailwindcss */@layer properties{@supports (x:y){*{--tw-x:0}}}@layer theme{:root{--color-white:#fff}}" +
  "@layer base{*{margin:0}}@layer components;@layer utilities{.p-1{padding:1px}}" +
  "@layer ui-base{:root{--ui-canvas:#fafafa}}@layer ui-theme{}@layer ui-accent{}@layer ui-font{}";

/** The page that links it, after a pre-paint script whose pack link is a string, not a sheet. */
const APP_PAGE =
  "<!doctype html><html><head><script>document.write('<link rel=\"stylesheet\" href=\"/api/themes/'+t+'/files/index.css\">')</script>" +
  '<link rel="stylesheet" crossorigin href="/assets/index-x1.css"></head><body></body></html>';

/** The served build's files: the base pack's sources, the app's sheet and the page linking it. */
async function makeBuild(): Promise<string> {
  const dir = await makeTempRoot();
  await fsp.mkdir(path.join(dir, "themes", "modern"), { recursive: true });
  await fsp.writeFile(
    path.join(dir, "themes", "modern", "pack.json"),
    JSON.stringify(BASE_MANIFEST),
  );
  await fsp.writeFile(path.join(dir, "themes", "modern", "tokens.css"), BASE_TOKENS);
  await fsp.mkdir(path.join(dir, "assets"), { recursive: true });
  await fsp.writeFile(path.join(dir, "assets", "index-x1.css"), APP_SHEET);
  await fsp.writeFile(path.join(dir, "index.html"), APP_PAGE);
  return dir;
}

/** A build carrying no pack sources: nothing an import can be checked against. */
async function makeBareBuild(): Promise<string> {
  const dir = await makeTempRoot();
  await fsp.mkdir(path.join(dir, "assets"), { recursive: true });
  await fsp.writeFile(path.join(dir, "assets", "index-x1.css"), APP_SHEET);
  await fsp.writeFile(path.join(dir, "index.html"), APP_PAGE);
  return dir;
}

const MARK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 4h8" stroke="currentColor"/></svg>';

/** A small pack: paper tokens, one recipe drawing its art, a readme. */
function packFiles(
  id: string,
  overrides: Record<string, string | null> = {},
): Record<string, string> {
  const files: Record<string, string | null> = {
    "pack.json": JSON.stringify({
      ...PACK_MANIFEST,
      id,
      names: { zh: "纸页", en: "Paper" },
      fonts: { ...PACK_MANIFEST.fonts },
    }),
    "tokens.css": `:root[data-theme="${id}"] { --ui-canvas: #f6f1e7; }\n:root[data-theme="${id}"].dark { --ui-canvas: #1c1a17; }\n`,
    // A drawing in a decoration home: the frosted layer.
    "recipes.css": `:root[data-theme="${id}"] .ui-glass[role="menu"] { background-image: url("art/mark.svg"); }\n`,
    "art/mark.svg": MARK_SVG,
    "README.md": "# Paper\n",
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(files).filter((entry): entry is [string, string] => entry[1] !== null),
  );
}

const zipOf = (files: Record<string, string>, folder = "") =>
  writePackArchive(
    new Map(Object.entries(files).map(([rel, body]) => [`${folder}${rel}`, text(body)])),
  );

describe("theme packs", () => {
  let root: string;
  let admin: Hono;
  let member: Hono;
  let announced: () => number;
  let pointAt: (dir: string) => void;
  let close: () => Promise<void>;
  /** The fixture build with the base pack's sources, that the store checks a pack against. */
  let built: string;

  const themesDir = () => path.join(root, "themes");

  /** Every stored file of a pack, by path, its install record left out. */
  async function stored(id: string): Promise<Map<string, string>> {
    const dir = path.join(themesDir(), id);
    const out = new Map<string, string>();
    for (const entry of await fsp.readdir(dir, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(dir, abs).split(path.sep).join("/");
      if (rel !== "installed.json") out.set(rel, await fsp.readFile(abs, "utf8"));
    }
    return out;
  }

  const upload = (zip: Uint8Array, query = "") =>
    admin.request(`/api/themes${query}`, { method: "POST", body: zip });

  async function imported(id: string, files = packFiles(id)): Promise<ThemePackImportResponse> {
    const res = await upload(zipOf(files, `${id}/`));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await res.json()) as ThemePackImportResponse;
  }

  beforeAll(async () => {
    root = await makeTempRoot();
    built = await makeBuild();
    let served = built;
    let changes = 0;
    const store = new ThemeStore({
      root,
      webFiles: () => ({ kind: "dir", dir: served }),
      now: () => new Date("2026-07-01T00:00:00.000Z"),
      // The clean baseline's rule table is the UI package's port; with none injected the
      // grammar checks alone hold, which is all the route and the store need. The real
      // table's cases stay with the server suite, which boots the real build.
      cleanliness: null,
    });
    const appFor = (id: string, isAdmin: boolean) => {
      const app = new Hono();
      app.onError(handleError);
      app.use("*", asUser(userRow(id, isAdmin)));
      app.route(
        "/api/themes",
        themeRoutes({
          store,
          announce: () => {
            changes++;
          },
        }),
      );
      return app;
    };
    admin = appFor("admin", true);
    member = appFor("member", false);
    announced = () => changes;
    pointAt = (dir: string) => {
      served = dir;
    };
    close = async () => {
      await removeTempRoot(root);
      await removeTempRoot(built);
    };
  });
  afterAll(() => close());

  it("lets a member list, load and export, and refuses their writes without touching the store", async () => {
    const { theme } = await imported("paper-read");
    const before = await stored("paper-read");
    const list = (await (await member.request("/api/themes")).json()) as ThemePacksResponse;
    expect(list.themes.map((pack) => pack.id)).toContain("paper-read");
    expect((await member.request(theme.href)).status).toBe(200);
    expect((await member.request("/api/themes/paper-read/export")).status).toBe(200);
    for (const res of [
      await member.request("/api/themes", {
        method: "POST",
        body: zipOf(packFiles("paper-other")),
      }),
      await member.request("/api/themes?replace=1", {
        method: "POST",
        body: zipOf(packFiles("paper-read")),
      }),
      await member.request("/api/themes/paper-read", { method: "DELETE" }),
    ]) {
      expect(res.status).toBe(403);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("admin_required");
    }
    expect(fs.existsSync(path.join(themesDir(), "paper-other"))).toBe(false);
    expect(await stored("paper-read")).toEqual(before);
  });

  it("answers an import with the pack, serves its files with their headers, and announces the change", async () => {
    const changesBefore = announced();
    const { theme } = await imported("paper-serve");
    expect(theme).toMatchObject({ id: "paper-serve", base: "modern", names: { en: "Paper" } });
    expect(theme.href).toBe(`/api/themes/paper-serve/files/index.css?v=${theme.v}`);
    expect(announced() - changesBefore).toBe(1);
    const css = await admin.request(theme.href);
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(css.headers.get("x-content-type-options")).toBe("nosniff");
    expect(css.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
    expect(css.headers.get("content-security-policy")).toBe("sandbox; default-src 'none'");
    expect(css.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    const body = await css.text();
    expect(body).toContain("@layer ui-theme{");
    // A drawing is addressed by the pack's content alone: its bytes are no build's.
    const art = /url\((\/api\/themes\/paper-serve\/files\/art\/mark\.svg\?v=[0-9a-f]{8})\)/.exec(
      body,
    )?.[1];
    expect(art).toBeDefined();
    const svg = await admin.request(art!);
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    expect(await svg.text()).toBe(MARK_SVG);
  });

  it("refuses an installed id unless replace=1, which serves it at a new version and keeps one upload", async () => {
    const { theme: first } = await imported("paper-swap");
    const before = await stored("paper-swap");
    const again = await upload(zipOf(packFiles("paper-swap")));
    expect(again.status).toBe(409);
    expect(((await again.json()) as { error: { details: unknown } }).error.details).toEqual({
      themeId: "paper-swap",
    });
    expect(await stored("paper-swap")).toEqual(before);

    const changed = packFiles("paper-swap", {
      "tokens.css": ':root[data-theme="paper-swap"] { --ui-canvas: #eeeeee; }\n',
    });
    const res = await upload(zipOf(changed), "?replace=1");
    expect(res.status).toBe(201);
    const { theme: second } = (await res.json()) as ThemePackImportResponse;
    expect(second.v).not.toBe(first.v);
    expect(await (await admin.request(second.href)).text()).toContain("#eee");
    const list = (await (await admin.request("/api/themes")).json()) as ThemePacksResponse;
    expect(list.themes.filter((pack) => pack.id === "paper-swap")).toEqual([second]);
    const archives = fs
      .readdirSync(path.join(themesDir(), "archives"))
      .filter((name) => name.startsWith("paper-swap-"));
    expect(archives).toHaveLength(1);
  });

  it("refuses a built-in id on import and on removal, and answers 404 for an id nothing installed", async () => {
    const reserved = await upload(zipOf(packFiles("modern")));
    expect(reserved.status).toBe(400);
    expect(((await reserved.json()) as { error: { code: string } }).error.code).toBe(
      "theme_id_reserved",
    );
    const builtin = await admin.request("/api/themes/modern", { method: "DELETE" });
    expect(((await builtin.json()) as { error: { code: string } }).error.code).toBe(
      "theme_builtin",
    );
    expect((await admin.request("/api/themes/nothing-here", { method: "DELETE" })).status).toBe(
      404,
    );
    expect((await admin.request("/api/themes/nothing-here/export")).status).toBe(404);
  });

  it("answers 400 theme_invalid for non-zip, traversal, and invalid-id uploads", async () => {
    const invalidId = packFiles("paper-invalid");
    invalidId["pack.json"] = JSON.stringify({ ...PACK_MANIFEST, id: "../outside" });
    const uploads = [
      text("not a zip"),
      zipOf({ ...packFiles("paper-traversal"), "../outside.txt": "x" }),
      zipOf(invalidId),
    ];

    for (const zip of uploads) {
      const res = await upload(zip);
      expect(res.status).toBe(400);
      const { error } = (await res.json()) as { error: { code: string; message: string } };
      expect(error.code).toBe("theme_invalid");
      expect(error.message).toBeTruthy();
    }
  });

  it("refuses a pack the grammar refuses, naming where, and stores nothing", async () => {
    const res = await upload(
      zipOf(
        packFiles("paper-bad", {
          "recipes.css": `\n:root[data-theme="paper-bad"] .ui-edge { color: red !important; }\n`,
        }),
      ),
    );
    expect(res.status).toBe(400);
    const { error } = (await res.json()) as {
      error: { code: string; details: Record<string, string> };
    };
    expect(error.code).toBe("theme_invalid");
    expect(error.details).toMatchObject({
      file: "recipes.css",
      line: "2",
      reason: "!important is refused",
    });
    expect(error.details.column).toMatch(/^\d+$/);
    expect(fs.existsSync(path.join(themesDir(), "paper-bad"))).toBe(false);
    const list = (await (await admin.request("/api/themes")).json()) as ThemePacksResponse;
    expect(list.themes.some((pack) => pack.id === "paper-bad")).toBe(false);
  });

  it("answers 422 for a newer theme API, 413 past 16 MiB, and 503 when the build carries no pack sources", async () => {
    const newer = packFiles("paper-new", {
      "pack.json": JSON.stringify({ ...PACK_MANIFEST, id: "paper-new", api: 2 }),
    });
    expect((await upload(zipOf(newer))).status).toBe(422);
    const big = new Uint8Array(16 * 1024 * 1024 + 1);
    big.set([0x50, 0x4b, 0x03, 0x04]);
    const tooLarge = await upload(big);
    expect(tooLarge.status).toBe(413);
    expect(((await tooLarge.json()) as { error: { code: string } }).error.code).toBe(
      "theme_too_large",
    );
    const bare = await makeBareBuild();
    try {
      pointAt(bare);
      const unavailable = await upload(zipOf(packFiles("paper-later")));
      expect(unavailable.status).toBe(503);
    } finally {
      pointAt(built);
      await removeTempRoot(bare);
    }
  });

  it.each([
    "pack.json",
    "README.md",
    "installed.json",
    "tokens.css",
    "../paper-files/installed.json",
    "%2e%2e/archives",
    "art/../installed.json",
  ])("serves no %s from a pack's folder", async (rel) => {
    if (!fs.existsSync(path.join(themesDir(), "paper-files"))) await imported("paper-files");
    expect((await member.request(`/api/themes/paper-files/files/${rel}`)).status).toBe(404);
  });

  it("stores the same files when an export is imported again, kept upload or not", async () => {
    await imported("paper-trip");
    const original = await stored("paper-trip");
    const exported = new Uint8Array(
      await (await admin.request("/api/themes/paper-trip/export")).arrayBuffer(),
    );
    expect((await admin.request("/api/themes/paper-trip", { method: "DELETE" })).status).toBe(204);
    expect((await upload(exported)).status).toBe(201);
    expect(await stored("paper-trip")).toEqual(original);

    for (const name of fs.readdirSync(path.join(themesDir(), "archives"))) {
      if (name.startsWith("paper-trip-")) fs.rmSync(path.join(themesDir(), "archives", name));
    }
    const fresh = new Uint8Array(
      await (await admin.request("/api/themes/paper-trip/export")).arrayBuffer(),
    );
    expect((await upload(fresh, "?replace=1")).status).toBe(201);
    expect(await stored("paper-trip")).toEqual(original);
  });
});
