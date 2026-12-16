/**
 * The pictures in a conversation, where the browser fetches them from (react-dom/server static
 * markup, node env, no DOM). A windowed history page carries each Trace image by reference
 * (`/api/sessions/<id>/trace-image?…`), and the browser follows an `<img src>` itself, with no
 * request for the fetch wrapper's routing rule to act on.
 *
 * - Given a Session that lives on another machine, an image the page names by reference is
 *   fetched from that machine, and only as it nears the viewport.
 * - Given a Session on this server, the reference is fetched here, as written.
 * - Given a steering message's image on a machine's Session, it is fetched from that machine.
 * - Given a photo the live stream wrote as a link (`/api/sessions/<id>/stream-image/<sha256>`)
 *   on a machine's Session, it is fetched from that machine, lazily.
 * - An image that arrived inline (a subagent's, an open fragment's) renders from its own bytes.
 * - Given a prompt (or a steering message) whose text names its image by an `[attached image: …]`
 *   line and whose image record follows it — what every image looks like since the Trace keeps
 *   only references — the picture is drawn once, from the line.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MessageStream,
  type StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";

import { MemoryRouter } from "react-router";
import {
  type ChatItem,
  forgetSessionMachines,
  rememberSessionMachine,
  LocaleProvider,
} from "@prismshadow/penguin-web/internal";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage().setItem("penguin.lang", "en");
});
afterEach(() => forgetSessionMachines());

const ctx: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};

/** The `<img>` tags a stream of these items renders. */
function imgTags(items: ChatItem[]): string[] {
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ["/"] },
      createElement(
        LocaleProvider,
        null,
        createElement(MessageStream, { items, version: 1, ctx, onAddExcerpt: () => {} }),
      ),
    ),
  );
  return html.match(/<img\b[^>]*>/g) ?? [];
}

const ref = (sessionId: string) => `/api/sessions/${sessionId}/trace-image?file=2&amp;ordinal=8`;

describe("transcript images", () => {
  it("a referenced image of a Session on another machine is fetched from that machine, lazily", () => {
    rememberSessionMachine("s-remote", "M1");
    const tags = imgTags([
      {
        kind: "user_image",
        id: 1,
        imageUrl: "/api/sessions/s-remote/trace-image?file=2&ordinal=8",
      },
    ]);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain(`src="/server/M1${ref("s-remote")}"`);
    expect(tags[0]).toContain('loading="lazy"');
  });

  it("a referenced image of a Session on this server is fetched here, as written", () => {
    const tags = imgTags([
      { kind: "user_image", id: 1, imageUrl: "/api/sessions/s-local/trace-image?file=2&ordinal=8" },
    ]);
    expect(tags[0]).toContain(`src="${ref("s-local")}"`);
  });

  it("a steering message's image on a machine's Session is fetched from that machine", () => {
    rememberSessionMachine("s-remote", "M1");
    const tags = imgTags([
      { kind: "user_text", id: 1, text: "start" },
      {
        kind: "user_steering",
        id: 2,
        text: "look at this too",
        images: ["/api/sessions/s-remote/trace-image?file=2&ordinal=8"],
      },
    ]);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain(`src="/server/M1${ref("s-remote")}"`);
  });

  it("a photo the live stream linked, on a machine's Session, is fetched from that machine, lazily", () => {
    rememberSessionMachine("s-remote", "M1");
    const link = `/api/sessions/s-remote/stream-image/${"ef".repeat(32)}`;
    const tags = imgTags([{ kind: "user_image", id: 1, imageUrl: link }]);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toContain(`src="/server/M1${link}"`);
    expect(tags[0]).toContain('loading="lazy"');
  });

  it("an image named by its path line and followed by its record is drawn once, from the line", () => {
    const line = "[attached image: /data/scratchpad/s-local/upload-0a1b2c3d.png]";
    const fromLine = "/api/sessions/s-local/scratchpad/upload-0a1b2c3d.png";
    const record = "/api/sessions/s-local/trace-image?file=1&ordinal=2";
    const prompt = imgTags([
      { kind: "user_text", id: 1, text: `what is this?\n\n${line}` },
      { kind: "user_image", id: 2, imageUrl: record },
    ]);
    expect(prompt).toHaveLength(1);
    expect(prompt[0]).toContain(`src="${fromLine}"`);

    const steering = imgTags([
      { kind: "user_text", id: 1, text: "start" },
      { kind: "user_steering", id: 2, text: `and this\n\n${line}`, images: [record] },
    ]);
    expect(steering).toHaveLength(1);
    expect(steering[0]).toContain(`src="${fromLine}"`);
  });

  it("an image that arrived inline renders from its own bytes", () => {
    rememberSessionMachine("s-remote", "M1");
    const bytes = "data:image/png;base64,iVBORw0KGgo=";
    const tags = imgTags([{ kind: "user_image", id: 1, imageUrl: bytes }]);
    expect(tags[0]).toContain(`src="${bytes}"`);
  });
});
