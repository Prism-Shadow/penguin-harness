/**
 * The Settings pages' preferences on the account: the known keys of PUT /api/me/prefs, and the
 * background image's own route.
 *
 * Mounted standalone over SETTINGS_SCHEMA, UiPrefsRepo, and BackgroundImagesRepo — without
 * the server or auth domain.
 */
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { wire } from "@prismshadow/penguin-core/kernel";
import { CreateTable, openDatabase } from "@prismshadow/penguin-library-db";
import { Amr, type AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import {
  accountPrefsRoutes,
  BACKGROUND_IMAGE_MAX_CHARS,
  type BackgroundImagePutResponse,
  type AccountPrefsResponse,
  type BackgroundImageResponse,
} from "../src/account-prefs-routes.js";
import { BackgroundImagesRepo } from "../src/repos/background-images.js";
import { UiPrefsRepo } from "../src/repos/ui-prefs.js";
import { SETTINGS_SCHEMA } from "../src/schema.js";

const USERS_STUB_SCHEMA = [
  new CreateTable(`CREATE TABLE IF NOT EXISTS users (user_id TEXT PRIMARY KEY);`),
];

interface Client {
  get(path: string): Promise<Response>;
  put(path: string, body: unknown): Promise<Response>;
}

function clientFor(app: Hono<AppEnv>, userId: string): Client {
  const headers = { "x-test-user": userId };
  return {
    get: (p) => Promise.resolve(app.request(p, { headers })),
    put: (p, body) =>
      Promise.resolve(
        app.request(p, {
          method: "PUT",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      ),
  };
}

/** A real 1x1 RGBA PNG. */
const PNG_1X1 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";

async function prefsOf(api: Client): Promise<AccountPrefsResponse["prefs"]> {
  return ((await (await api.get("/api/me/prefs")).json()) as AccountPrefsResponse).prefs;
}

async function imageOf(api: Client): Promise<BackgroundImageResponse> {
  return (await (await api.get("/api/me/background-image")).json()) as BackgroundImageResponse;
}

describe("the account's Settings preferences", () => {
  let db: DatabaseSync;
  let ann: Client;
  let ben: Client;

  beforeEach(() => {
    db = openDatabase(":memory:", [USERS_STUB_SCHEMA, SETTINGS_SCHEMA]);
    db.prepare("INSERT INTO users (user_id) VALUES (?), (?)").run("ann", "ben");
    const prefsRepo = wire(UiPrefsRepo, { db });
    const backgroundImages = wire(BackgroundImagesRepo, { db });

    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("/api/me/*", async (c, next) => {
      const userId = c.req.header("x-test-user") ?? "ann";
      c.set("user", {
        userId,
        passwordHash: "",
        isAdmin: false,
        passwordIsInitial: false,
        displayName: null,
        avatar: null,
        createdAt: "2026-01-01T00:00:00.000Z",
      });
      c.set("authContext", { principalId: userId, isAdmin: false, amr: Amr.PASSWORD.values });
      c.set("amr", Amr.PASSWORD);
      await next();
    });
    app.route(
      "/api/me",
      accountPrefsRoutes({
        prefsRepo,
        backgroundImages,
        validateDraftShortcuts: () => [],
      }),
    );

    ann = clientFor(app, "ann");
    ben = clientFor(app, "ben");
  });

  afterEach(() => {
    db.close();
  });

  it("stores the preferences beside the other keys, and refuses a malformed one whole", async () => {
    await ann.put("/api/me/prefs", { lastProjectId: "ann-default_project" });
    const settings = {
      themeMode: "dark",
      themeId: "geek",
      lang: "en",
      currency: "CNY",
      toolAliases: false,
      activityDisplayMode: "compact",
      notifications: true,
      pluginsLayout: "cards",
      sendShortcut: "mod-enter",
      uploadOriginalImages: true,
      background: { transparency: 40, mode: "tile", position: "center top" },
    };
    expect((await ann.put("/api/me/prefs", settings)).status).toBe(200);
    expect(await prefsOf(ann)).toEqual({ lastProjectId: "ann-default_project", ...settings });

    for (const bad of [
      { themeId: "two words" },
      { toolAliases: "yes" },
      { sendShortcut: true },
      { uploadOriginalImages: "yes" },
      { background: { transparency: 40, position: "center top" } },
    ]) {
      const res = await ann.put("/api/me/prefs", { lang: "zh", ...bad });
      expect(res.status).toBe(400);
    }
    expect((await prefsOf(ann)).lang).toBe("en");
  });

  it("refuses the background image's id through the prefs", async () => {
    const res = await ann.put("/api/me/prefs", { backgroundImageId: "forged" });
    expect(res.status).toBe(400);
    expect((await prefsOf(ann)).backgroundImageId).toBeUndefined();
  });

  it("keeps the background image apart, named by an id in the prefs", async () => {
    const put = await ann.put("/api/me/background-image", { image: PNG_1X1 });
    expect(put.status).toBe(200);
    const { imageId } = (await put.json()) as BackgroundImagePutResponse;
    expect(imageId).toEqual(expect.any(String));
    expect((await prefsOf(ann)).backgroundImageId).toBe(imageId);
    expect(await imageOf(ann)).toEqual({ image: PNG_1X1, imageId });
    // The same image again: nothing a browser compares has changed.
    const again = (await (
      await ann.put("/api/me/background-image", { image: PNG_1X1 })
    ).json()) as BackgroundImagePutResponse;
    expect(again.imageId).toBe(imageId);
    expect(await imageOf(ben)).toEqual({ image: null, imageId: null });

    for (const image of [
      "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
      "https://example.com/wallpaper.png",
      `data:image/png;base64,${"A".repeat(BACKGROUND_IMAGE_MAX_CHARS)}`,
    ]) {
      expect((await ann.put("/api/me/background-image", { image })).status).toBe(400);
    }
    expect((await imageOf(ann)).image).toBe(PNG_1X1);

    const removed = await ann.put("/api/me/background-image", { image: null });
    expect(((await removed.json()) as BackgroundImagePutResponse).imageId).toBeNull();
    expect(await imageOf(ann)).toEqual({ image: null, imageId: null });
    expect((await prefsOf(ann)).backgroundImageId).toBeNull();
  });
});
