/**
 * The way from the hero's picture to the real app: given a language and a mode, the link opens the
 * gallery's page of that surface in the same language and mode.
 */
import { describe, expect, it } from "vitest";
import { gallerySurfaceUrl } from "../src/lib/live-frame";

describe("the link to the live app", () => {
  it.each([
    ["zh", false, "/gallery/s/chat-new?lang=zh&mode=light"],
    ["en", true, "/gallery/s/chat-new?lang=en&mode=dark"],
  ] as const)("keeps the visitor's language and mode (%s, dark: %s)", (locale, dark, url) => {
    expect(gallerySurfaceUrl("chat-new", locale, dark)).toBe(url);
  });
});
