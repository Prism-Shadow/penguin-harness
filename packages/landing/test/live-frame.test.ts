/**
 * The way from the hero's picture to the real app: the link opens the gallery's page of that
 * surface in English, as the picture is, and in the visitor's mode.
 */
import { describe, expect, it } from "vitest";
import { gallerySurfaceUrl } from "../src/lib/live-frame";

describe("the link to the live app", () => {
  it.each([
    [false, "/gallery/s/chat-new?lang=en&mode=light"],
    [true, "/gallery/s/chat-new?lang=en&mode=dark"],
  ])("keeps the visitor's mode (dark: %s)", (dark, url) => {
    expect(gallerySurfaceUrl("chat-new", dark)).toBe(url);
  });
});
