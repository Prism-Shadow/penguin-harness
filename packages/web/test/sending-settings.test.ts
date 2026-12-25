// @vitest-environment jsdom
/**
 * How messages are sent, set on Settings › Chat & notifications (web/src/lib/sending-prefs.ts), and the message
 * box's "+" menu, which had these settings before and holds only what is added or switched on now.
 *
 * - Given a fresh account, the page shows Steer and original images off; a choice takes effect at
 *   once, its line says what the chosen way does, and both reach the account.
 * - Given Queue or Interrupt, a message to a run nobody saw waits for its end.
 * - Given a choice made in another window, this one shows it and sends by it, without a reload.
 * - Given original images on, a phone photo within what models accept is uploaded as picked; given
 *   them off, the same photo goes up as its 2000 px copy.
 * - The menu names what can be added, then the modes, and neither setting.
 */
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiPrefs } from "@prismshadow/penguin-server/api";
import { ifBusy } from "@prismshadow/penguin-library-session/web/chat/steer-mode";
import { ChatPage } from "../../../library/setting/src/web/pages/chat/page";
import { flushAccountSync } from "../src/lib/account-sync/sync";
import {
  SEND_SHORTCUT_KEY,
  STEER_MODE_KEY,
  UPLOAD_ORIGINAL_KEY,
} from "../src/lib/account-sync/prefs";
import { steerModeNow } from "../src/lib/sending-prefs";
import { S } from "../src/lib/strings";
import { BackgroundProvider } from "../src/state/background";
import { ThemeProvider } from "../src/state/theme";
import { fakeBrowserImage, fakeImageCodec } from "./helpers/browser-image";
import { button, click, hasButton, pickFile, unmountAll, waitFor } from "./helpers/dom";
import { draftWorld, mountDraft, mountInWorld, type DraftWorld } from "./helpers/draft-world";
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

const CHAT_PAGE = {
  sub: [],
  machine: null,
  model: { viewer: { isAdmin: false, sessionVia: "password" }, contributed: [], categories: [] },
} as unknown as Parameters<typeof ChatPage>[0];

async function openPage() {
  await mountInWorld(h(ThemeProvider, null, h(BackgroundProvider, null, h(ChatPage, CHAT_PAGE))));
  await waitFor(() => row("send-mode") !== null);
}
const row = (anchor: string) =>
  document.querySelector<HTMLElement>(`[data-settings-anchor="${anchor}"]`)!;
const ways = () => [...row("send-mode").querySelectorAll<HTMLElement>('[role="radio"]')];
const way = () => ways().find((el) => el.getAttribute("aria-checked") === "true")?.textContent;
const sendKey = () =>
  [...document.querySelectorAll<HTMLElement>('[role="radio"][aria-checked="true"]')]
    .map((el) => el.textContent)
    .find((text) => /Enter/.test(text ?? ""));
const original = () => row("upload-original").querySelector<HTMLElement>('[role="switch"]')!;

/** The draft page with the "+" menu open. */
async function openPlusMenu() {
  await mountDraft();
  await waitFor(() => document.querySelector("textarea") !== null);
  await waitFor(() => hasButton(S.chat.plusMenu), 40);
  await click(button(S.chat.plusMenu));
  await waitFor(() => document.querySelector('[role="menu"] [role^="menuitem"]') !== null, 40);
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

describe("how messages are sent", () => {
  it("takes a choice at once, says what it does, and carries it to the account", async () => {
    const world = draftWorld();
    await openPage();
    expect(way()).toBe(S.chat.steerModeSteer);
    expect(original().getAttribute("aria-checked")).toBe("false");
    expect(ifBusy([])).toEqual({ steerIfBusy: true });

    await click(ways().find((el) => el.textContent === S.chat.steerModeInterrupt)!);
    expect(way()).toBe(S.chat.steerModeInterrupt);
    expect(row("send-mode").textContent).toContain(S.chat.steerModeInterruptHint);
    expect(ifBusy([])).toEqual({ queueIfBusy: true });
    await click(original());
    expect(original().getAttribute("aria-checked")).toBe("true");
    await flushAccountSync();
    expect(Object.assign({}, ...accountWrites(world))).toMatchObject({
      steerMode: "interrupt",
      uploadOriginalImages: true,
    });
  });

  it("shows what the account holds, in a browser with nothing cached", async () => {
    draftWorld({ account: { uploadOriginalImages: true, steerMode: "followup" } });
    await openPage();
    expect(way()).toBe(S.chat.steerModeFollowUp);
    expect(original().getAttribute("aria-checked")).toBe("true");
  });

  it("follows a choice made in another window", async () => {
    draftWorld();
    await openPage();
    const elsewhere = (key: string, value: string) =>
      act(async () => {
        localStorage.setItem(key, value);
        window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
      });
    await elsewhere(STEER_MODE_KEY, "followup");
    expect(way()).toBe(S.chat.steerModeFollowUp);
    expect(steerModeNow()).toBe("followup");
    expect(ifBusy([])).toEqual({ queueIfBusy: true });
    await elsewhere(UPLOAD_ORIGINAL_KEY, "1");
    expect(original().getAttribute("aria-checked")).toBe("true");
    await elsewhere(SEND_SHORTCUT_KEY, "mod-enter");
    expect(sendKey()).toMatch(/⌘Enter|Ctrl\+Enter/);
  });

  it("is not in the message box's menu, which names what to add and then the modes", async () => {
    draftWorld();
    await openPlusMenu();
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    const at = [
      S.chat.uploadImage,
      S.chat.uploadFile,
      S.chat.recordAudio,
      S.chat.skillsSelect,
      S.chat.goalMode,
    ].map((name) => menu.textContent!.indexOf(name));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[0]).toBeGreaterThanOrEqual(0);
    expect(menu.textContent).not.toContain(S.chat.steerModeLabel);
    expect(menu.textContent).not.toContain(S.chat.uploadOriginal);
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
