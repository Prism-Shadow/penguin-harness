/**
 * The fonts an account keeps: GET|POST /api/me/fonts, GET|DELETE /api/me/fonts/:id.
 *
 * - Given a TTF or a WOFF2, when it is sent, then it is kept under the family it names, once
 *   however often it is sent, served as a font to its own account and to nobody else, and gone
 *   when it is removed.
 * - Given anything else (a script, a cut-off file, a collection, a packed file whose sizes lie),
 *   then it is refused and nothing is kept.
 * - Given a font whose maker forbids passing it on, then it is refused by that name.
 * - Given a choice of own fonts in the preferences, then names, ids and scales are checked, and a
 *   name that could end a style sheet's string is refused.
 * - Given a database from before the fonts, when the server starts on it, then it keeps fonts too,
 *   and an account's go with the account.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { brotliCompressSync } from "node:zlib";
import type { UserFontResponse, UserFontsResponse } from "../src/me-routes.js";
import { apiClient, makeTempRoot, provisionUser, removeTempRoot } from "./helpers.js";
import { createAuthTestApp } from "./standalone-app.js";
import type { AuthTestApp } from "./standalone-app.js";

type Client = ReturnType<typeof apiClient>;

/** The tables every font has, empty but for the name and the licence bits. */
function tables({ family = "Made Up", fsType = 0 } = {}): Array<[string, Buffer]> {
  const text = Buffer.from(family, "utf16le").swap16();
  const name = Buffer.alloc(18);
  [0, 1, 18, 3, 1, 0x409, 1, text.length, 0].forEach((v, i) => name.writeUInt16BE(v, i * 2));
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(700, 4);
  os2.writeUInt16BE(fsType, 8);
  return [
    ["cmap", Buffer.alloc(4)],
    ["head", Buffer.alloc(54)],
    ["hhea", Buffer.alloc(36)],
    ["hmtx", Buffer.alloc(4)],
    ["maxp", Buffer.alloc(6)],
    ["name", Buffer.concat([name, text])],
    ["OS/2", os2],
  ];
}
function ttf(options?: Parameters<typeof tables>[0]): Buffer {
  const parts = tables(options);
  const head = Buffer.alloc(12 + parts.length * 16);
  head.writeUInt32BE(0x00010000, 0);
  head.writeUInt16BE(parts.length, 4);
  let at = head.length;
  parts.forEach(([tag, body], i) => {
    head.write(tag, 12 + i * 16, "latin1");
    head.writeUInt32BE(at, 20 + i * 16);
    head.writeUInt32BE(body.length, 24 + i * 16);
    at += body.length;
  });
  return Buffer.concat([head, ...parts.map(([, body]) => body)]);
}
function woff2({ lie = 0 } = {}): Buffer {
  const parts = tables();
  const directory = Buffer.from(parts.flatMap(([, body], i) => [i, body.length + lie]));
  const packed = brotliCompressSync(Buffer.concat(parts.map(([, body]) => body)));
  const head = Buffer.alloc(48);
  head.write("wOF2", 0, "latin1");
  head.writeUInt32BE(48 + directory.length + packed.length, 8);
  head.writeUInt16BE(parts.length, 12);
  head.writeUInt32BE(packed.length, 20);
  return Buffer.concat([head, directory, packed]);
}

describe("an account's fonts", () => {
  let t: AuthTestApp;
  let ann: Client;
  const cookies = new Map<Client, string>();
  let ben: Client;
  beforeEach(async () => {
    t = await createAuthTestApp();
    [ann, ben] = (await Promise.all(["ann", "ben"].map((id) => provisionUser(t, id)))).map(
      ({ cookie }) => {
        const api = apiClient(t.app, cookie);
        cookies.set(api, cookie);
        return api;
      },
    ) as [Client, Client];
  });
  afterEach(() => t.cleanup());

  const send = (api: Client, bytes: Buffer, name = "file.ttf") =>
    t.app.request(`/api/me/fonts?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream", cookie: cookies.get(api)! },
      body: new Uint8Array(bytes),
    });
  const fontsOf = async (api: Client) =>
    ((await (await api.get("/api/me/fonts")).json()) as UserFontsResponse).fonts;

  it("keeps a font once, serves it to its own account alone, and lets it go", async () => {
    const bytes = ttf();
    const kept = await send(ann, bytes);
    expect(kept.status).toBe(201);
    const { font } = (await kept.json()) as UserFontResponse;
    expect(font).toMatchObject({
      name: "Made Up",
      format: "ttf",
      weight: 700,
      italic: false,
      variable: false,
    });
    expect((await send(ann, bytes)).status).toBe(200);
    expect(await fontsOf(ann)).toEqual([font]);

    const served = await ann.get(`/api/me/fonts/${font.id}`);
    expect(served.headers.get("content-type")).toBe("font/ttf");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(bytes);
    expect((await ben.get(`/api/me/fonts/${font.id}`)).status).toBe(404);
    expect(await fontsOf(ben)).toEqual([]);

    await ben.delete(`/api/me/fonts/${font.id}`);
    expect(await fontsOf(ann)).toHaveLength(1);
    expect((await ann.delete(`/api/me/fonts/${font.id}`)).status).toBe(204);
    expect(await fontsOf(ann)).toEqual([]);
  });

  it("reads a packed font's name, and falls back on the file's", async () => {
    const packed = (await (await send(ann, woff2())).json()) as UserFontResponse;
    expect(packed.font).toMatchObject({ name: "Made Up", format: "woff2" });
    const nameless = (await (
      await send(ann, ttf({ family: "" }), 'My "Font".TTF')
    ).json()) as UserFontResponse;
    expect(nameless.font.name).toBe("My Font");
  });

  it("refuses what is not a font, whatever it is called", async () => {
    const collection = ttf();
    collection.write("ttcf", 0, "latin1");
    for (const bytes of [
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'></svg>".repeat(3)),
      Buffer.alloc(0),
      ttf().subarray(0, 100),
      ttf().subarray(0, -40),
      collection,
      woff2({ lie: 9 }),
      woff2().subarray(0, -3),
    ]) {
      expect((await send(ann, bytes)).status).toBe(400);
    }
    expect(await fontsOf(ann)).toEqual([]);
  });

  it("does not keep a font its maker forbids to pass on", async () => {
    const res = await send(ann, ttf({ fsType: 2 }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "font_restricted" } });
    expect(await fontsOf(ann)).toEqual([]);
  });

  it("checks the chosen fonts as the preferences store them", async () => {
    const latin = { name: "Maple Mono NF CN", bold: "Maple Mono NF CN Bold", scale: 101.5 };
    const variable = { name: "Inter", variable: true, scale: 100 };
    const file = { name: "霞鹜文楷", file: "A".repeat(22), scale: 100 };
    const put = (ownFonts: unknown) => ann.put("/api/me/prefs", { fontLatin: "own", ownFonts });
    expect((await put({ latin: { ...latin, extra: 1 }, cjk: file, mono: variable })).status).toBe(
      200,
    );
    const { prefs } = (await (await ann.get("/api/me/prefs")).json()) as {
      prefs: { ownFonts: unknown };
    };
    expect(prefs.ownFonts).toEqual({ latin, cjk: file, mono: variable });
    for (const bad of [
      { name: 'x");}*{display:none}', scale: 100 },
      { name: "a\\", scale: 100 },
      { name: "a\nb", scale: 100 },
      { name: "", scale: 100 },
      { name: "a", scale: 200 },
      { name: "a", scale: 100, file: "../../etc/passwd" },
      { name: "a", scale: 100, bold: "</style>" },
    ]) {
      expect((await put({ mono: bad })).status, JSON.stringify(bad)).toBe(400);
    }
  });

  it("comes to a database from before it, and an account's fonts go with the account", async () => {
    const root = await makeTempRoot();
    try {
      const before = await createAuthTestApp({ root, durableDatabase: true });
      before.db.exec("DROP TABLE user_fonts");
      await before.cleanup();
      await t.cleanup();
      t = await createAuthTestApp({ root, durableDatabase: true });
      for (const id of ["cat", "dan"]) {
        const { cookie } = await provisionUser(t, id);
        const api = apiClient(t.app, cookie);
        cookies.set(api, cookie);
        expect((await send(api, ttf())).status).toBe(201);
      }
      t.db.exec("DELETE FROM users WHERE user_id = 'dan'");
      expect(t.db.prepare("SELECT user_id FROM user_fonts").all()).toEqual([{ user_id: "cat" }]);
    } finally {
      await removeTempRoot(root);
    }
  });
});
