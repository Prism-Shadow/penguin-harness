// @vitest-environment jsdom
/**
 * Video and audio files in the Files panel (library/workspace/src/web/workspace-browser.tsx),
 * against a Session's Workspace behind the package's fetch fake that lists a video, an audio file
 * a file of a type nothing can preview, and a text file and a picture that are deleted meanwhile.
 *
 * - Given a video, when it is opened, it plays in the browser's player straight from the file's
 *   content URL, and the panel reads nothing of it first.
 * - Given an audio file, when it is opened, it plays in the audio player from its content URL.
 * - Given a video the browser cannot decode, when the player fails, the preview says the browser
 *   cannot play it and to download it instead — and Download is still in the path row.
 * - Given a file of a type nothing previews, it still says the type is not supported.
 * - Given a text file or a picture that was deleted after its row was drawn, it says that the file
 *   is gone. A picture a reply names in another case than the disk has it is shown.
 */
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, S } from "@prismshadow/penguin-web/internal";
import { WorkspaceBrowser } from "@prismshadow/penguin-library-workspace/web/workspace-browser";
import { ADMIN_ME } from "@prismshadow/penguin-web/test-helpers/admin-settings";
import {
  click,
  mount,
  settle,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import type { FetchRequest } from "@prismshadow/penguin-web/test-helpers/fetch";
import { SignedIn } from "@prismshadow/penguin-web/test-helpers/signed-in";

const SESSION = "session-media";
const FILES = ["teaser.mp4", "voice.flac", "archive.tar.gz", "notes.md", "chart.png"];

function disk(): { contentReads: () => FetchRequest[]; remove: (name: string) => void } {
  let there = FILES;
  const fetch = stubFetch(async ({ method, path, query }) => {
    if (path === "/api/me") return json(ADMIN_ME);
    if (path === "/api/me/prefs") return json({ prefs: {} });
    const base = `/api/sessions/${SESSION}/files`;
    if (path === base && method === "GET") {
      return json({
        path: query.get("path") ?? "",
        entries: there.map((name) => ({
          name,
          kind: "file",
          sizeBytes: 80 * 1024 * 1024,
          mtime: "2026-12-11T00:00:00Z",
        })),
      });
    }
    // As on a Mac: a name in another case is the same file.
    const asked = (query.get("path") ?? "").toLowerCase();
    if (path === `${base}/content` && !there.some((name) => name.toLowerCase() === asked))
      return apiError(404, "path_not_found");
    if (path === `${base}/content` && method === "GET") {
      return new Response(new Uint8Array([0, 1, 2, 3]), {
        headers: { "content-type": "application/octet-stream", etag: 'W/"1"' },
      });
    }
    return apiError(404, "not_found");
  });
  return {
    remove: (name) => {
      there = there.filter((other) => other !== name);
    },
    contentReads: () =>
      fetch.requests.filter(
        (r) =>
          r.method === "GET" &&
          r.path.endsWith("/files/content") &&
          // The first byte of a download, which says whether the file is still there.
          r.query.get("download") === null,
      ),
  };
}

const panel = (openRequest?: { path: string }) =>
  h(
    AuthProvider,
    null,
    h(
      SignedIn,
      null,
      h(WorkspaceBrowser, {
        scope: { kind: "session", sessionId: SESSION },
        active: true,
        openRequest,
      }),
    ),
  );

async function open(name: string, meanwhile = () => {}): Promise<void> {
  await mount(panel());
  await waitFor(() => document.querySelector(`[data-tree-path="${name}"]`) !== null);
  meanwhile();
  await click(document.querySelector(`[data-tree-path="${name}"]`)!);
}

const player = () => document.querySelector<HTMLMediaElement>("video, audio");
const contentPath = (src: string | null) =>
  src === null ? null : new URL(src, "http://localhost").searchParams.get("path");

afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("a media file in the Files panel", () => {
  it("plays a video straight from its content URL, read by nothing first", async () => {
    const files = disk();
    await open("teaser.mp4");
    await waitFor(() => player() !== null);

    const video = player()!;
    expect(video.tagName).toBe("VIDEO");
    // The kit's Video draws the controls itself.
    expect(document.querySelector("[data-slot=video-play-button]")).not.toBeNull();
    expect(contentPath(video.getAttribute("src"))).toBe("teaser.mp4");
    expect(files.contentReads()).toEqual([]);
  });

  it("plays an audio file in the audio player", async () => {
    disk();
    await open("voice.flac");
    await waitFor(() => player() !== null);

    expect(player()!.tagName).toBe("AUDIO");
    expect(contentPath(player()!.getAttribute("src"))).toBe("voice.flac");
  });

  it("says to download instead when the browser cannot play the video", async () => {
    disk();
    await open("teaser.mp4");
    await waitFor(() => player() !== null);

    await act(async () => {
      player()!.dispatchEvent(new Event("error"));
    });

    expect(player()).toBeNull();
    expect(document.body.textContent).toContain(S.files.previewUnplayable);
    expect(document.querySelector(`button[aria-label="${S.files.download}"]`)).not.toBeNull();
  });

  it("still calls a type nothing previews unsupported", async () => {
    disk();
    await open("archive.tar.gz");
    await waitFor(() => document.body.textContent?.includes(S.files.previewUnsupported) === true);
    expect(player()).toBeNull();
  });

  it.each(["notes.md", "chart.png"])("says that %s, deleted meanwhile, is gone", async (name) => {
    const files = disk();
    await open(name, () => files.remove(name));
    await waitFor(() => document.body.textContent?.includes(S.files.previewGone) === true);
    expect(document.body.textContent).not.toContain(S.files.previewUnsupported);
  });

  it("shows a picture whose name is asked for in another case", async () => {
    disk();
    await mount(panel({ path: "Chart.png" }));
    await waitFor(() => document.querySelector('img[src*="Chart.png"]') !== null);
    await settle();
    expect(document.querySelector('img[src*="Chart.png"]')).not.toBeNull();
    expect(document.body.textContent).not.toContain(S.files.previewGone);
  });
});
