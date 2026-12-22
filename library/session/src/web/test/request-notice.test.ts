/**
 * What a model request that failed says in the conversation (features/chat/request-notice.ts):
 * one notice per retry ladder, and the fatal error's notice, in each language: a title that says
 * where it stands over one sentence. The words are pinned as the reader sees them. The attempt counts every
 * request of the turn, the first one included, of the engine's ceiling.
 *
 * - Given a live countdown, the line counts down to the next attempt and, once due, says it is
 *   going out; Retry now and Stop retrying are offered, each the caller's own press.
 * - Given no countdown, it says the attempt is going out and offers nothing.
 * - Given the retry went out, it records the attempt sent and offers nothing.
 * - Given the ladder ended the run, it says what happened, how often it was tried (after one, not)
 *   and what to do, with the help for it (failure-help.test.ts).
 * - Why, while it goes on, is the cause in words and the HTTP status the provider's message names, never the
 *   provider's message itself; a cause with no words still reads as one.
 * - Given a fatal error, it says what happened and what to do, never the provider's words.
 */
import { describe, expect, it, vi } from "vitest";
import {
  llmErrorNotice,
  requestNotice,
} from "@prismshadow/penguin-library-session/web/chat/request-notice";
import type { RequestRetryPresses } from "@prismshadow/penguin-library-session/web/chat/request-notice";
import {
  type LlmErrorItem,
  type ReconnectItem,
  setActiveStrings,
  zh,
  en,
} from "@prismshadow/penguin-web/internal";

const NEXT_AT = Date.parse("2026-10-26T09:00:23.000Z");
const MESSAGE = '503 {"type":"error","error":{"type":"overloaded_error"}}';

const ladder = (over: Partial<ReconnectItem> = {}): ReconnectItem => ({
  kind: "reconnect",
  id: 1,
  status: "retryable",
  attempt: 2,
  retrying: false,
  errorCode: "network",
  errorMessage: MESSAGE,
  ...over,
});

function inLang<T>(lang: "zh" | "en", read: () => T): T {
  setActiveStrings(lang === "en" ? en : zh);
  try {
    return read();
  } finally {
    setActiveStrings(zh);
  }
}

/** The line in a language: its words (for 23 s left while counting), the presses it offers. */
const lineIn = (
  lang: "zh" | "en",
  item: ReconnectItem,
  countdownTo: number | null = null,
  presses: RequestRetryPresses = {},
) =>
  inLang(lang, () => {
    const notice = requestNotice(item, countdownTo, presses);
    return {
      phase: notice.phase,
      title: notice.title,
      line: notice.countdown === null ? notice.text : notice.countdown(23),
      due: notice.text,
      presses: [notice.retryNow?.label, notice.stop?.label].filter((label) => label !== undefined),
      notice,
    };
  });

describe("a retry ladder's line", () => {
  it("counts down to the next attempt of the ceiling, says it is going out once due, and offers the caller's two presses", () => {
    const onRetryNow = vi.fn();
    const onStop = vi.fn();
    const zhLine = lineIn("zh", ladder(), NEXT_AT, { onRetryNow, onStop });
    expect(zhLine).toMatchObject({
      phase: "waiting",
      title: "正在重试",
      line: "23 秒后发起第 3/10 次请求。上次失败：网络或服务暂时不可用（HTTP 503）",
      due: "正在发起第 3/10 次请求。上次失败：网络或服务暂时不可用（HTTP 503）",
      presses: ["立即重试", "放弃重试"],
    });
    expect(zhLine.notice.nextAt).toBe(NEXT_AT);
    void zhLine.notice.retryNow!.onClick();
    void zhLine.notice.stop!.onClick();
    expect(onRetryNow).toHaveBeenCalledOnce();
    expect(onStop).toHaveBeenCalledOnce();
    expect(lineIn("en", ladder(), NEXT_AT, { onRetryNow, onStop })).toMatchObject({
      title: "Retrying",
      line: "Attempt 3/10 in 23 s. Last failure: network or service temporarily unavailable (HTTP 503)",
      due: "Sending attempt 3/10. Last failure: network or service temporarily unavailable (HTTP 503)",
      presses: ["Retry now", "Stop retrying"],
    });
  });

  it("without a countdown says the attempt is going out, and offers nothing", () => {
    expect(lineIn("zh", ladder(), null, { onRetryNow: vi.fn(), onStop: vi.fn() })).toMatchObject({
      phase: "trying",
      title: "正在重试",
      line: "正在发起第 3/10 次请求。上次失败：网络或服务暂时不可用（HTTP 503）",
      presses: [],
    });
  });

  it("records the attempt sent once the retry went out, and offers nothing", () => {
    expect(lineIn("zh", ladder({ retrying: true }))).toMatchObject({
      phase: "retried",
      title: "已重试",
      line: "已发起第 3/10 次请求。上次失败：网络或服务暂时不可用（HTTP 503）",
      presses: [],
    });
    expect(lineIn("en", ladder({ retrying: true })).line).toBe(
      "Attempt 3/10 sent. Last failure: network or service temporarily unavailable (HTTP 503)",
    );
  });

  it("once the ladder ended the run, says what happened, how often it was tried and what to do", () => {
    const gaveUp = ladder({
      attempt: 6,
      gaveUp: true,
      errorCode: "timeout",
      errorMessage: undefined,
    });
    expect(lineIn("zh", gaveUp)).toMatchObject({
      phase: "gaveUp",
      title: "模型服务迟迟没有回应",
      line: "已尝试 6 次。请检查网络连接，再重试。",
      presses: [],
      notice: { help: { fix: "again" } },
    });
    expect(lineIn("en", gaveUp)).toMatchObject({
      title: "The model provider took too long to answer",
      line: "Tried 6 times. Check your internet connection, then retry.",
    });
    expect(lineIn("en", ladder({ attempt: 1, gaveUp: true }))).toMatchObject({
      title: "The model provider is having a problem",
      line: "This usually passes. Retry in a few minutes.",
    });
  });

  it("never carries the provider's message, and a cause with no words still reads as one", () => {
    const line = lineIn("en", ladder({ errorMessage: "upstream exploded: sk-abc123secret" })).line;
    expect(line).not.toContain("upstream exploded");
    const unknown = { errorCode: "something_new", errorMessage: undefined };
    expect(lineIn("en", ladder(unknown)).line).toBe(
      "Sending attempt 3/10. Last failure: cause unknown",
    );
  });
});

describe("a fatal error's notice", () => {
  const fatal = (over: Partial<LlmErrorItem> = {}): LlmErrorItem => ({
    kind: "llm_error",
    id: 1,
    errorCode: "auth",
    errorMessage: "401 invalid x-api-key",
    ...over,
  });

  it("says what happened and what to do, never the provider's words", () => {
    expect(inLang("zh", () => llmErrorNotice(fatal()))).toMatchObject({
      title: "模型服务不接受这个 API key",
      text: "换一个可用的 key，再重试。",
      help: { fix: "key", label: "更换 key" },
    });
    const model = { provider: "deepseek", modelId: "deepseek-chat" };
    expect(inLang("en", () => llmErrorNotice(fatal({ model })))).toMatchObject({
      title: "DeepSeek doesn’t accept this API key",
      text: "Enter a key that works, then retry.",
      help: { fix: "key", label: "Change key" },
    });
    const unknown = inLang("en", () =>
      llmErrorNotice(fatal({ errorCode: undefined, errorMessage: "boom" })),
    );
    expect(unknown).toMatchObject({
      title: "The request failed without a reason",
      text: "You can retry. The full record is in Details.",
    });
  });
});
