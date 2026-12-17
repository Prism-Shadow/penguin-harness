// @vitest-environment jsdom
/**
 * "Upload original images", the composer's "+" menu setting (library/session web/chat
 * upload-original.ts and chat-input.tsx), on the new-chat page against the draft world's server.
 *
 * - Given a fresh account, the switch is off and what it changes is not on screen until the "?"
 *   beside its name is opened; a click turns it on at once, the menu stays open, and the choice
 *   reaches the account.
 * - Given an account that holds it on, a browser with nothing cached opens with it on.
 * - Given it on, a phone photo within what models accept is uploaded as picked; given it off, the
 *   same photo goes up as its 2000 px copy.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiPrefs } from "@prismshadow/penguin-server/api";
import { S } from "../src/lib/strings";
import { fakeBrowserImage, fakeImageCodec } from "./helpers/browser-image";
import {
  button,
  click,
  hasButton,
  pickFile,
  unmountAll,
  waitFor,
} from "./helpers/dom";
import { draftWorld, mountDraft, type DraftWorld } from "./helpers/draft-world";
import { json, routeXhrToFetch, type FetchRequest } from "./helpers/fetch";

// The page's socket is the test's to drive (see draft-send.test.ts for the one seam).
vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  sessionStorage.clear();
});

const MB = 1024 * 1024;

/** The setting: the kit menu's check row named by its text (the "?" inside it is a control of its own). */
const settingRow = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')].find((row) =>
    row.textContent?.trim().startsWith(S.chat.uploadOriginal),
  ) ?? null;
const setting = () => {
  const row = settingRow();
  if (row === null) throw new Error(`no menu check row named ${JSON.stringify(S.chat.uploadOriginal)}`);
  return row;
};

/** The draft page with the "+" menu open. */
async function openPlusMenu() {
  await mountDraft();
  await waitFor(() => document.querySelector("textarea") !== null);
  await waitFor(() => hasButton(S.chat.plusMenu), 40);
  await click(button(S.chat.plusMenu));
  await waitFor(() => settingRow() !== null, 40);
}

/** The preference writes the account received, merged in order. */
function accountWrites(world: DraftWorld): UiPrefs[] {
  return world.fetch.requests
    .filter((r) => r.method === "PUT" && r.path === "/api/me/prefs")
    .map((r) => r.body as UiPrefs);
}

/** A 12 MP phone photo of 3 MB, stored upright (only its header is ever read). */
function phonePhoto(): File {
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02])], "IMG_0001.jpg", {
    type: "image/jpeg",
  });
  Object.defineProperty(file, "size", { value: 3 * MB });
  return file;
}

/** A world whose server stages uploads, recording each. */
function stagingWorld(account: UiPrefs = {}) {
  const uploads: FetchRequest[] = [];
  const world = draftWorld({
    account,
    extra: (request) => {
      if (request.path !== "/api/me/uploads" || request.method !== "POST") return undefined;
      uploads.push(request);
      return json({ uploadId: `up-${uploads.length}`, size: 0 }, 201);
    },
  });
  routeXhrToFetch();
  return { world, uploads };
}

/** Picks `file` through the "+" menu's image chooser and waits for its upload. */
async function pickImage(file: File, uploads: FetchRequest[]) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"][accept="image/*"]')!;
  await pickFile(input, file);
  await waitFor(() => uploads.length === 1, 60);
}

describe("Upload original images", () => {
  it("is off for a fresh account, explains itself behind its '?', turns on at a click with the menu still open, and reaches the account", async () => {
    const world = draftWorld();
    await openPlusMenu();

    expect(setting().getAttribute("aria-checked")).toBe("false");
    // What it changes is not on screen until the "?" beside the name is opened.
    const explained = () => document.body.textContent?.includes(S.chat.uploadOriginalInfo);
    expect(explained()).toBe(false);
    await click(button(S.common.moreInfoAbout(S.chat.uploadOriginal)));
    expect(explained()).toBe(true);
    // Opening it changed nothing.
    expect(setting().getAttribute("aria-checked")).toBe("false");

    await click(setting());
    // Still in the open menu, and on.
    expect(setting().getAttribute("aria-checked")).toBe("true");
    await vi.waitFor(() => {
      expect(accountWrites(world).map((w) => w.uploadOriginalImages)).toContain(true);
    });
  });

  it("opens on for an account that holds it on, in a browser with nothing cached", async () => {
    draftWorld({ account: { uploadOriginalImages: true } });
    await openPlusMenu();
    expect(setting().getAttribute("aria-checked")).toBe("true");
  });

  it("uploads a photo within what models accept as picked when on, and its 2000 px copy when off", async () => {
    const photo = phonePhoto();
    fakeBrowserImage();
    const codec = fakeImageCodec({ pictures: new Map([[photo, { width: 4032, height: 3024 }]]) });

    const on = stagingWorld({ uploadOriginalImages: true });
    await openPlusMenu();
    await pickImage(photo, on.uploads);
    expect(on.uploads[0]!.body).toBe(photo);

    await unmountAll();
    localStorage.clear();
    const off = stagingWorld();
    await openPlusMenu();
    await pickImage(photo, off.uploads);
    expect(codec.encodedAs(off.uploads[0]!.body as Blob)).toMatchObject({
      width: 2000,
      height: 1500,
    });
  });
});
