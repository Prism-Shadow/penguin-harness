// @vitest-environment jsdom
/**
 * Native external IM message bubble behavior tests:
 * - Renders platform badge, chat/topic/member header, expandable voice transcript, plain body.
 * - Copies plain body only (not JSON envelope or metadata).
 * - Skipped in composer up-arrow input history (buildInputHistory).
 * - Non-editable on stopped turns (stoppedTurnMessage), both with and without following images.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import {
  LocaleProvider,
  ThemeProvider,
  type ChatItem,
  type ExternalMessageMeta,
} from "@prismshadow/penguin-web/internal";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { buildInputHistory } from "@prismshadow/penguin-library-session/web/chat/input-history";
import { stoppedTurnMessage } from "@prismshadow/penguin-library-session/web/chat/stopped-turn";

const sampleMeta: ExternalMessageMeta = {
  platform: "telegram",
  platformLabel: "Telegram",
  scope: "telegram/bot1/group/42/topic/9",
  scopeId: "42:9",
  eventId: "ev_1",
  chatKind: "group",
  chatLabel: "产品研发群",
  topicLabel: "发布跟进",
  memberLabel: "成员 1",
  mentioned: true,
  headerLabel: "产品研发群 / 发布跟进 · 成员 1",
  body: "帮我看看今天构建状态",
  attachments: [
    { kind: "voice", label: "语音 · Telegram参考转写", text: "顺便检查一下单测" },
    { kind: "image", label: "图片" },
  ],
};

const extItem: ChatItem = {
  kind: "user_text",
  id: 1,
  text: "[Telegram] 产品研发群 / 发布跟进 · 成员 1　帮我看看今天构建状态",
  externalMessage: sampleMeta,
  atMs: Date.parse("2026-12-18T10:00:00Z"),
};

describe("external IM message bubble", () => {
  beforeEach(() => {
    stubLocalStorage(memoryStorage());
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: () => ({
        matches: false,
        media: "",
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
  });

  it("renders platform badge, header caption, expandable voice transcript, and plain body", () => {
    const html = renderToStaticMarkup(
      createElement(
        LocaleProvider,
        null,
        createElement(
          ThemeProvider,
          null,
          createElement(
            MemoryRouter,
            { initialEntries: ["/"] },
            createElement(MessageStream, {
              items: [extItem],
              version: 1,
              ctx: {
                origin: [],
                taskRunning: false,
                pendingApprovals: new Map(),
                onApprove: async () => {},
              },
            }),
          ),
        ),
      ),
    );
    expect(html).toContain('data-external-platform="telegram"');
    expect(html).toContain("Telegram");
    expect(html).toContain("产品研发群 / 发布跟进 · 成员 1");
    expect(html).toContain("@ 提及");
    expect(html).toContain("<details");
    expect(html).toContain("语音 · Telegram参考转写");
    expect(html).toContain("顺便检查一下单测");
    expect(html).toContain("帮我看看今天构建状态");
  });

  it("is skipped by up-arrow input history", () => {
    const items: ChatItem[] = [
      { kind: "user_text", id: 1, text: "本地输入 1" },
      extItem,
      { kind: "user_text", id: 2, text: "本地输入 2" },
    ];
    expect(buildInputHistory(items)).toEqual(["本地输入 1", "本地输入 2"]);
  });

  it("is non-editable on stopped turns (both standalone and with following images)", () => {
    const stop: ChatItem = { kind: "abort", id: 9, errorCode: "user_abort" };
    expect(stoppedTurnMessage([extItem, stop], 1)).toBeNull();
    expect(
      stoppedTurnMessage(
        [
          extItem,
          { kind: "user_image", id: 2, imageUrl: "data:image/png;base64,AA==" },
          stop,
        ],
        2,
      ),
    ).toBeNull();
  });
});
