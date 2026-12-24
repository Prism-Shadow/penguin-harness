// @vitest-environment jsdom
/**
 * The stop marker that ends the conversation offers Edit beside Retry. A press hands
 * the page the message the stopped run still holds. The transcript is rendered for real,
 * with `onEditStopped` recording what the composer receives.
 *
 * Which message, and when there is one:
 * - Given a prompt sent with Skills, images and attached files, then stopped, as the last line
 *   while no Task runs, the marker offers Retry then Edit, and Edit hands over the text the
 *   person sent, its images, its files and its Skills — not the Skills block or the attachment
 *   lines.
 * - Given a prompt whose image is named by a path line and also sent as a reference record to
 *   the same file, Edit hands the image over once, from its line; given an older prompt with no
 *   line, the image record behind it is the image.
 * - Given a run that was itself a Retry of an earlier stopped one, Edit hands over the message
 *   that opened the first: it is the input both runs held.
 * - Given a prompt of images alone, Edit hands over the images and no text.
 * - Given a Skills-only send, the line the composer sent in place of a body does not come back.
 * - Given a marker that is not the last line, a Task running, a run opened by something nobody
 *   typed (a hook's continue, a schedule), a turn that ran to its cap, a Task that completed
 *   between the message and the marker (a compaction stopped after a finished reply), or a
 *   subagent's stream, there is no Edit.
 *
 * Pressing it:
 * - While the message is being read, another press cannot start a second read. Once the
 *   composer accepts or refuses the message, or the read fails, pressing Edit on the same
 *   marker hands over the original message again.
 *
 * Reading the message back:
 * - Given images by Trace reference and files in the scratchpad, they come back as `data:` URLs
 *   (files under their names) read from the Session's own server; inline images and the text
 *   pass through; an attachment that can no longer be read is left out, the rest restored.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { buildScheduledMessage } from "@prismshadow/amsp/markers";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { buildSkillsMessage } from "@prismshadow/penguin-library-session/web/chat/skill-use";
import type { StoppedMessage } from "@prismshadow/penguin-library-session/web/chat/stopped-turn";
import { readStoppedMessage } from "@prismshadow/penguin-library-session/web/chat/stopped-turn-content";
import { type ChatItem, LocaleProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { button, click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { apiError, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

/** The transcript as the page draws it: under the locale, the theme and a Router. */
const RouterStream = (props: ComponentProps<typeof MessageStream>) =>
  createElement(
    LocaleProvider,
    null,
    createElement(
      ThemeProvider,
      null,
      createElement(MemoryRouter, { initialEntries: ["/"] }, createElement(MessageStream, props)),
    ),
  );

/** The names of every rendered button: its label, or its words with the tags dropped. */
const pressNames = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)].map(
    (m) => /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? m[2]!.replace(/<[^>]*>/g, ""),
  );

const DIR = "/home/u/.penguin/data/p1/agents/a1/scratchpad/s1";
const stop: ChatItem = { kind: "abort", id: 90, errorCode: "user_abort" };
const reply = (id: number, text = "Partial answer"): ChatItem => ({
  kind: "assistant_text",
  id,
  text,
  streaming: false,
});
const stats = (id: number): ChatItem => ({
  kind: "task_stats",
  id,
  stats: null,
  assistantText: "",
});
const user = (id: number, text: string, sender?: "harness"): ChatItem => ({
  kind: "user_text",
  id,
  text,
  ...(sender ? { sender } : {}),
});
const image = (id: number, imageUrl: string): ChatItem => ({ kind: "user_image", id, imageUrl });

const base: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
  onRetry: async () => {},
};

function render(items: ChatItem[], over: Partial<StreamRenderContext> = {}): string[] {
  const html = renderToStaticMarkup(
    createElement(RouterStream, {
      items,
      version: 1,
      ctx: { ...base, onEditStopped: async () => true, ...over },
      onAddExcerpt: () => {},
    }),
  );
  return pressNames(html);
}

/** What a press of Edit hands the page, after mounting `items` for real. */
async function edited(items: ChatItem[]): Promise<StoppedMessage> {
  const onEditStopped = vi.fn(async (_message: StoppedMessage) => true);
  await mount(
    createElement(RouterStream, {
      items,
      version: 1,
      ctx: { ...base, onEditStopped },
      onAddExcerpt: () => {},
    }),
  );
  await click(button(S.chat.editStopped));
  expect(onEditStopped).toHaveBeenCalledOnce();
  return onEditStopped.mock.calls[0]![0];
}

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

describe("Edit on a stopped run — which message", () => {
  it("hands over what the person sent: text, images, files and Skills, without the blocks", async () => {
    const sent = buildSkillsMessage(
      ["deploy", "review"],
      `Ship it to EU\n\n[attached file: ${DIR}/plan.md]\n[attached image: ${DIR}/shot.png]`,
    );
    const items = [user(1, sent), image(2, "penguin-file:shot.png"), reply(3), stop];
    // The marker's presses close the transcript: Retry, then Edit.
    expect(render(items).slice(-2)).toEqual([S.chat.retryRun, S.chat.editStopped]);
    expect(await edited(items)).toEqual({
      text: "Ship it to EU",
      images: [`/api/sessions/s1/scratchpad/shot.png`],
      files: [`${DIR}/plan.md`],
      skills: ["deploy", "review"],
    });
  });

  it("hands over the image record of an older prompt that names no image by line", async () => {
    const items = [user(1, "Describe this"), image(2, "data:image/png;base64,AAAA"), stop];
    expect(await edited(items)).toEqual({
      text: "Describe this",
      images: ["data:image/png;base64,AAAA"],
      files: [],
      skills: [],
    });
  });

  it("after a Retry that was stopped too, hands over the message both runs held", async () => {
    const items = [
      user(1, "Earlier, finished"),
      reply(2, "Done."),
      stats(3),
      user(4, "Translate this"),
      stop,
      stats(5),
      reply(6),
      { ...stop, id: 91 },
    ];
    expect((await edited(items)).text).toBe("Translate this");
  });

  it("hands over a prompt of images alone as images and no text", async () => {
    const items = [reply(1, "Done."), stats(2), image(3, "data:image/png;base64,AAAA"), stop];
    expect(await edited(items)).toEqual({
      text: "",
      images: ["data:image/png;base64,AAAA"],
      files: [],
      skills: [],
    });
  });

  it("drops the line the composer sent in place of a body for a Skills-only send", async () => {
    const sent = buildSkillsMessage(["deploy"], S.chat.skillsAutoMessage(["deploy"]));
    expect(await edited([user(1, sent), stop])).toEqual({
      text: "",
      images: [],
      files: [],
      skills: ["deploy"],
    });
  });

  it.each<[string, ChatItem[], Partial<StreamRenderContext>]>([
    ["the marker is not the last line", [user(1, "Hi"), stop, reply(2)], {}],
    ["a Task is running", [user(1, "Hi"), stop], { taskRunning: true }],
    [
      "a hook's continue opened the run",
      [user(1, "Hi"), reply(2), user(3, "go on", "harness"), stop],
      {},
    ],
    [
      "a schedule opened the run",
      [user(1, buildScheduledMessage("nightly", "2026-10-22T00:00:00Z", "run it")), stop],
      {},
    ],
    [
      "the run ran to its turn cap",
      [user(1, "Hi"), { kind: "abort", id: 90, errorCode: "max_turns" }],
      {},
    ],
    [
      "a Task completed after the message",
      [
        user(1, "Hi"),
        reply(2, "Done."),
        stats(3),
        { ...stop, errorCode: "compaction_interrupted" },
      ],
      {},
    ],
    ["the stream is a subagent's", [user(1, "Hi"), stop], { origin: ["child-1"] }],
  ])("offers no Edit when %s", (_, items, over) => {
    expect(render(items, over)).not.toContain(S.chat.editStopped);
  });
});

describe("Edit on a stopped run — pressing it", () => {
  it.each(["accepted", "refused", "failed"] as const)(
    "first restore %s — ignores overlapping presses and offers the same message again",
    async (outcome) => {
      const pending = Promise.withResolvers<boolean>();
      const onEditStopped = vi
        .fn(async (_message: StoppedMessage) => true)
        .mockReturnValueOnce(pending.promise);
      const items = [user(1, "Hi"), stop];
      const props = { items, version: 1, ctx: { ...base, onEditStopped }, onAddExcerpt: () => {} };
      await mount(createElement(RouterStream, props));

      await click(button(S.chat.editStopped));
      // Off for presses, not for the focus, which stays on it.
      expect(button(S.chat.editStopped).getAttribute("aria-disabled")).toBe("true");
      await click(button(S.chat.editStopped));
      expect(onEditStopped).toHaveBeenCalledOnce();

      await run(() => {
        if (outcome === "failed") pending.reject(new Error("Read failed"));
        else pending.resolve(outcome === "accepted");
      });
      await click(button(S.chat.editStopped));
      expect(onEditStopped.mock.calls.map(([message]) => message.text)).toEqual(["Hi", "Hi"]);
      expect(button(S.chat.editStopped).getAttribute("aria-disabled")).not.toBe("true");
    },
  );
});

describe("Edit on a stopped run — reading the message back", () => {
  it("restores a recording as a playable clip only for a model with audio input", async () => {
    stubFetch(() => new Response("RIFF", { headers: { "content-type": "audio/wav" } }));
    const message = { text: "", images: [], files: [`${DIR}/upload-1234abcd.wav`], skills: [] };
    const dataUrl = "data:audio/wav;base64,UklGRg==";
    const enabled = await readStoppedMessage(message, true);
    expect(enabled.audio).toEqual([dataUrl]);
    expect(enabled.files).toEqual([]);
    const disabled = await readStoppedMessage(message, false);
    expect(disabled.audio).toBeUndefined();
    expect(disabled.files).toEqual([{ fileName: "upload-1234abcd.wav", dataUrl }]);
  });

  it("reads referenced images and scratchpad files into data URLs, leaving out what is gone", async () => {
    const fetch = stubFetch((req) => {
      if (req.path === "/api/sessions/s1/trace-image") {
        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { "content-type": "image/png" },
        });
      }
      if (req.path === "/api/sessions/s1/scratchpad/plan.md") {
        return new Response("# Plan", { headers: { "content-type": "application/octet-stream" } });
      }
      return apiError(404, "file_not_found");
    });
    const restored = await readStoppedMessage({
      text: "Ship it",
      images: ["data:image/png;base64,AAAA", "/api/sessions/s1/trace-image?file=0&ordinal=4"],
      files: [`${DIR}/plan.md`, `${DIR}/gone.csv`],
      skills: ["deploy"],
    });
    expect(restored).toEqual({
      text: "Ship it",
      images: ["data:image/png;base64,AAAA", "data:image/png;base64,AQID"],
      files: [
        { fileName: "plan.md", dataUrl: `data:application/octet-stream;base64,${btoa("# Plan")}` },
      ],
      skills: ["deploy"],
    });
    // The inline image is carried as it is: only the reference and the two files were fetched.
    expect(fetch.requests).toHaveLength(3);
  });
});
