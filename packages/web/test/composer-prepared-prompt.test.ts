// @vitest-environment jsdom
/**
 * Where a new chat's composer opens a text it already holds.
 *
 * - Given a prompt written for the reader (a guide's step, a "Create with AI" button), it opens at
 *   its first line, which is what has to be read before it is sent.
 * - Given a draft the reader was typing, it opens at its end, so typing goes on from there.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  draftKey,
  saveDraft,
  type DraftCache,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import { ADMIN_ME } from "./helpers/admin-settings";
import { unmountAll, waitFor } from "./helpers/dom";
import { draftWorld, mountDraft, PROJECT_ID } from "./helpers/draft-world";

vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

const TEXT = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join("\n");
const composer = () => document.querySelector("textarea")!;

async function openWith(draft: DraftCache) {
  // jsdom lays nothing out: the text is taller than its box.
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(900);
  draftWorld();
  saveDraft(draftKey(ADMIN_ME.user.userId, PROJECT_ID), draft);
  await mountDraft();
  await waitFor(() => composer()?.value === TEXT);
}

describe("a new chat that already holds a text", () => {
  it("opens a prompt written for the reader at its first line", async () => {
    await openWith({ text: TEXT, aiPrefill: true });
    expect(composer().selectionStart).toBe(0);
    expect(composer().scrollTop).toBe(0);
  });

  it("opens the reader's own draft at its end", async () => {
    await openWith({ text: TEXT });
    expect(composer().selectionStart).toBe(TEXT.length);
    expect(composer().scrollTop).toBe(900);
  });
});
