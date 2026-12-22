/**
 * What a model request that failed says in the conversation (features/chat/request-notice.ts):
 * one notice line per retry ladder, and the fatal error's line, in each language. The words are
 * the line's whole text, so they are pinned as the reader sees them. The attempt counts every
 * request of the turn, the first one included, of the engine's ceiling.
 *
 * - Given a ladder that goes on, it stays one notice through waiting, sending, the attempt running
 *   and the next wait: one title, both presses offered throughout (Retry now held while there is no
 *   wait to skip), and in the sentence only the count and its end change.
 * - Given something came of the attempt, it records that it was sent again and offers nothing.
 * - Given the ladder ended the run, it says what happened, how often it was tried (after one, not)
 *   and what to do, with the help for it (failure-help.test.ts).
 * - What happened is said in words, never the provider's message or a status code; a cause with no
 *   words still reads as one.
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
  goesOn?: boolean,
) =>
  inLang(lang, () => {
    const notice = requestNotice(item, countdownTo, presses, goesOn);
    return {
      phase: notice.phase,
      line: notice.countdown === null ? notice.text : notice.countdown(23),
      due: notice.text,
      presses: [notice.retryNow?.label, notice.stop?.label].filter((label) => label !== undefined),
      notice,
    };
  });

describe("a retry ladder's line", () => {
  it("counts down to the next attempt of the ceiling, and offers the caller's two presses", () => {
    const onRetryNow = vi.fn();
    const onStop = vi.fn();
    const zhLine = lineIn("zh", ladder(), NEXT_AT, { onRetryNow, onStop });
    expect(zhLine).toMatchObject({
      phase: "waiting",
      line: "[重试中]：模型服务暂时出了问题。第 3 次尝试（最多 10 次）将在 23 秒后开始。",
      due: "[重试中]：模型服务暂时出了问题。第 3 次尝试（最多 10 次）正在进行。",
      presses: ["立即重试", "放弃重试"],
    });
    expect(zhLine.notice.nextAt).toBe(NEXT_AT);
    void zhLine.notice.retryNow!.onClick();
    void zhLine.notice.stop!.onClick();
    expect(onRetryNow).toHaveBeenCalledOnce();
    expect(onStop).toHaveBeenCalledOnce();
    expect(lineIn("en", ladder(), NEXT_AT, { onRetryNow, onStop })).toMatchObject({
      line: "[Retrying]: The model provider is having a problem. Attempt 3 of 10 starts in 23 s.",
      due: "[Retrying]: The model provider is having a problem. Attempt 3 of 10 is running.",
      presses: ["Retry now", "Stop retrying"],
    });
  });

  it("stays one line from one attempt to the next, with both presses in place", () => {
    const presses = { onRetryNow: vi.fn(), onStop: vi.fn() };
    const steps = [
      lineIn("en", ladder(), NEXT_AT, presses),
      lineIn("en", ladder(), null, presses),
      lineIn("en", ladder({ retrying: true }), null, presses, true),
      lineIn("en", ladder({ attempt: 3 }), NEXT_AT, presses),
    ];
    expect(steps.map((step) => step.presses)).toEqual(
      steps.map(() => ["Retry now", "Stop retrying"]),
    );
    expect(steps.map((step) => step.notice.retryNow!.disabled)).toEqual([false, true, true, false]);
    const said = "[Retrying]: The model provider is having a problem. ";
    expect(steps.map((step) => step.line)).toEqual([
      `${said}Attempt 3 of 10 starts in 23 s.`,
      `${said}Attempt 3 of 10 is running.`,
      `${said}Attempt 3 of 10 is running.`,
      `${said}Attempt 4 of 10 starts in 23 s.`,
    ]);
  });

  it("records that it was sent again once something came of it, and offers nothing", () => {
    const presses = { onRetryNow: vi.fn(), onStop: vi.fn() };
    expect(lineIn("zh", ladder({ retrying: true }), null, presses)).toMatchObject({
      phase: "retried",
      line: "[已重试]：模型服务暂时出了问题。已重新发送，这是第 3 次尝试（最多 10 次）。",
      presses: [],
    });
    expect(lineIn("en", ladder({ retrying: true })).line).toBe(
      "[Retried]: The model provider is having a problem. It was sent again, as attempt 3 of 10.",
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
      line: "[请求失败]：模型服务迟迟没有回应。已尝试 6 次。请检查网络连接，再重试。",
      presses: [],
      notice: { help: { fix: "again" } },
    });
    expect(lineIn("en", gaveUp).line).toBe(
      "[Failed]: The model provider took too long to answer. Tried 6 times. Check your internet connection, then retry.",
    );
    expect(lineIn("en", ladder({ attempt: 1, gaveUp: true })).line).toBe(
      "[Failed]: The model provider is having a problem. This usually passes. Retry in a few minutes.",
    );
  });

  it("never carries the provider's message, and a cause with no words still reads as one", () => {
    const line = lineIn("en", ladder({ errorMessage: "503 exploded: sk-abc123secret" })).line;
    expect(line).not.toMatch(/exploded|503/);
    const unknown = { errorCode: "something_new", errorMessage: undefined };
    expect(lineIn("en", ladder(unknown)).line).toBe(
      "[Retrying]: The request failed without a reason. Attempt 3 of 10 is running.",
    );
  });
});

describe("a fatal error's line", () => {
  const fatal = (over: Partial<LlmErrorItem> = {}): LlmErrorItem => ({
    kind: "llm_error",
    id: 1,
    errorCode: "auth",
    errorMessage: "401 invalid x-api-key",
    ...over,
  });

  it("says what happened and what to do, never the provider's words", () => {
    expect(inLang("zh", () => llmErrorNotice(fatal()))).toMatchObject({
      text: "[请求失败]：模型服务不接受这个 API key。换一个可用的 key，再重试。",
      help: { fix: "key", label: "更换 key" },
    });
    const model = { provider: "deepseek", modelId: "deepseek-chat" };
    expect(inLang("en", () => llmErrorNotice(fatal({ model })))).toMatchObject({
      text: "[Failed]: DeepSeek doesn’t accept this API key. Enter a key that works, then retry.",
      help: { fix: "key", label: "Change key" },
    });
    expect(
      inLang("en", () => llmErrorNotice(fatal({ errorCode: undefined, errorMessage: "boom" }))),
    ).toMatchObject({
      text: "[Failed]: The request failed without a reason. You can retry. The full record is in Details.",
    });
  });
});
