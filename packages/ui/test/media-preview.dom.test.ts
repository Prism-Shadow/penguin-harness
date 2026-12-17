// @vitest-environment jsdom
/**
 * MediaPreview (src/components/files/media-preview/media-preview.tsx) on a live page: a video or
 * an audio file in the browser's own player.
 *
 * - Given a video, the player streams from the file's URL with its controls, starts on nothing
 *   but the metadata, and never plays by itself; an audio file gets the audio player the same way.
 * - Given a file the browser cannot decode, when the player fails, the caller's note takes its
 *   place — no broken player is left on screen.
 * - Given a failed file, when another file is shown in its place, that one gets a player again.
 */
import { act, createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { MediaPreview } from "../src/components/files/media-preview/media-preview";
import type { MediaPreviewProps } from "../src/components/files/media-preview/media-preview";
import { mount, unmountAll } from "./helpers/dom";

afterEach(async () => {
  await unmountAll();
});

const UNPLAYABLE = "The browser can't play this file; download instead";

const preview = (props: Partial<MediaPreviewProps> = {}) =>
  createElement(MediaPreview, {
    kind: "video",
    src: "/files/content?path=clip.mp4",
    title: "clip.mp4",
    unplayable: UNPLAYABLE,
    ...props,
  });

const player = () => document.querySelector<HTMLMediaElement>("video, audio");

async function fail(element: HTMLMediaElement): Promise<void> {
  await act(async () => {
    element.dispatchEvent(new Event("error"));
  });
}

describe("a media file in the preview", () => {
  it("plays a video from its URL with controls, fetching only metadata and never autoplaying", async () => {
    await mount(preview());
    const video = player()!;
    expect(video.tagName).toBe("VIDEO");
    expect(video.getAttribute("src")).toBe("/files/content?path=clip.mp4");
    expect(video.controls).toBe(true);
    expect(video.getAttribute("preload")).toBe("metadata");
    expect(video.autoplay).toBe(false);
    expect(video.getAttribute("aria-label")).toBe("clip.mp4");
  });

  it("plays an audio file in the audio player", async () => {
    await mount(
      preview({ kind: "audio", src: "/files/content?path=talk.flac", title: "talk.flac" }),
    );
    const audio = player()!;
    expect(audio.tagName).toBe("AUDIO");
    expect(audio.getAttribute("src")).toBe("/files/content?path=talk.flac");
    expect(audio.controls).toBe(true);
  });

  it("says to download instead once the browser fails to decode the file", async () => {
    const page = await mount(
      preview({ src: "/files/content?path=prores.mov", title: "prores.mov" }),
    );
    await fail(player()!);
    expect(player()).toBeNull();
    expect(page.container.textContent).toBe(UNPLAYABLE);
  });

  it("gives the next file a player of its own after one failed", async () => {
    const page = await mount(preview({ src: "/files/content?path=prores.mov" }));
    await fail(player()!);
    await page.rerender(preview({ src: "/files/content?path=clip.mp4" }));
    expect(player()?.getAttribute("src")).toBe("/files/content?path=clip.mp4");
  });
});
