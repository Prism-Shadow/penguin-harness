// @vitest-environment jsdom
/**
 * Pasting into the message box (chat-input.tsx), up to what the message then carries:
 * - Given a csv copied in Finder, ⌘V stages it as a file and uploads it; its name does not land
 *   in the text as well.
 * - Given cells copied in Excel (text, HTML and a drawing of them), the paste is left to the text
 *   box: nothing is staged.
 * - Given goal mode, which carries no files, a pasted csv is refused in words.
 * - Given a folder, it is refused in words, by name.
 * - Given the box of a subagent's conversation, which takes text only, a pasted file is refused in
 *   words and nothing is staged.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { hearToasts } from "@prismshadow/penguin-web/test-helpers/toasts";
import { AuthProvider, LocaleProvider, S } from "@prismshadow/penguin-web/internal";
import { ChatInput } from "@prismshadow/penguin-library-session/web/chat/chat-input";
import { resetAllSessionUiSnapshots } from "@prismshadow/penguin-library-session/web/chat/session-ui-state";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import { mount, settle, unmountAll, waitFor } from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  routeXhrToFetch,
  stubFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const CSV = new File(["region,total\nNorth,120\n"], "sales.csv", { type: "text/csv" });
const DRAWN = new File(["x"], "image.png", { type: "image/png" });

let uploads: string[] = [];
let toasts: ReturnType<typeof hearToasts>;

beforeEach(() => {
  toasts = hearToasts();
  stubLocalStorage();
  // jsdom has no `matchMedia`; the box asks it for the window's width: a wide one.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  uploads = [];
  stubFetch(async ({ path, url, method }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    if (path.startsWith("/api/me/uploads") && method === "POST") {
      uploads.push(url);
      return json({ uploadId: `up-${uploads.length}` }, 201);
    }
    return apiError(404, "not_found");
  });
  routeXhrToFetch();
});
afterEach(async () => {
  await unmountAll();
  resetAllSessionUiSnapshots();
  vi.restoreAllMocks();
});

async function composer(extra: Partial<ComponentProps<typeof ChatInput>> = {}) {
  const props = {
    status: "idle",
    sessionId: "s-paste",
    agents: [],
    skills: [],
    approvalMode: "always-ask",
    approvalModes: ["always-ask"],
    modelRef: { provider: "openai", modelId: "gpt-4o" },
    contextNow: 0,
    onSend: async () => true,
    onStop: async () => {},
    ...extra,
  } as ComponentProps<typeof ChatInput>;
  const page = h(SignedIn, null, h(LocaleProvider, null, h(ChatInput, props)));
  await mount(h(MemoryRouter, null, h(AuthProvider, null, page)));
  await waitFor(() => document.querySelector("textarea") !== null);
}

/** ⌘V with this clipboard; answers whether the text box was left to paste it its own way. */
async function paste(
  files: readonly { file: File; folder?: boolean }[],
  data: Record<string, string>,
): Promise<boolean> {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      items: files.map(({ file, folder }) => ({
        kind: "file",
        type: file.type,
        getAsFile: () => file,
        webkitGetAsEntry: () => ({ isDirectory: folder === true, name: file.name }),
      })),
      files: files.map(({ file }) => file),
      getData: (type: string) => data[type] ?? "",
    },
  });
  await act(async () => {
    document.querySelector("textarea")!.dispatchEvent(event);
  });
  await settle();
  return !event.defaultPrevented;
}
const page = () => document.body.textContent ?? "";

describe("pasting into the message box", () => {
  it("stages a file copied in Finder, once, and uploads it", async () => {
    await composer();
    expect(await paste([{ file: CSV }], { "text/plain": "sales.csv" })).toBe(false);
    expect(page().split("sales.csv")).toHaveLength(2);
    expect(uploads).toHaveLength(1);
    expect(uploads[0]).toContain("name=sales.csv");
    expect(uploads[0]).toContain("kind=file");
  });

  it("leaves cells copied in Excel to the text box, without their drawing", async () => {
    await composer();
    const left = await paste([{ file: DRAWN }], {
      "text/plain": "North\t120",
      "text/html": "<table><tr><td>North</td><td>120</td></tr></table>",
    });
    expect(left).toBe(true);
    expect(uploads).toHaveLength(0);
  });

  it("says why a file is not taken in goal mode", async () => {
    await composer({ initialGoal: true });
    await paste([{ file: CSV }], { "text/plain": "sales.csv" });
    expect(uploads).toHaveLength(0);
    expect(toasts).toEqual([["info", S.chat.dropFilesGoalHint]]);
  });

  it("refuses a folder by name", async () => {
    await composer();
    await paste([{ file: new File([], "Reports"), folder: true }], { "text/plain": "Reports" });
    expect(uploads).toHaveLength(0);
    expect(toasts).toEqual([["error", S.chat.pasteRefused(["Reports"])]]);
  });

  it("refuses a file in a subagent's box, which takes text only", async () => {
    await composer({ variant: "subagent" });
    expect(await paste([{ file: CSV }], { "text/plain": "sales.csv" })).toBe(false);
    expect(uploads).toHaveLength(0);
    expect(toasts).toEqual([["info", S.chat.textOnlyBox]]);
  });
});
