/**
 * What a model request that failed says in the conversation (features/chat/request-notice.ts):
 * one sentence per retry ladder, and the fatal error's notice, in each language: what happened over
 * what to do. The words are pinned as the reader sees them. The attempt counts every
 * request of the turn, the first one included, of the engine's ceiling.
 *
 * - Given a ladder that goes on, it stays one notice through waiting, sending, the attempt running
 *   and the next wait: one sentence, both presses offered throughout (Retry now held while there is no
 *   wait to skip), and in the sentence only the count and its end change.
 * - Given the provider asked for the wait, the line says so while it waits, and once the run ended on
 *   it, when to come back; given the wait is the ladder's own, it does not.
 * - Given a wait, the notice as drawn says the time that is left in the unit its sentence names, and
 *   gives the seconds a place of their own while they are what counts.
 * - Given something came of the attempt, it records that it was sent again and offers nothing.
 * - Given the ladder ended the run, it says what happened, how often it was tried (after one, not)
 *   and what to do, with the help for it (failure-help.test.ts).
 * - Given a place without the button, as a subagent's own view, it asks for nothing.
 * - What happened is said in words, never the provider's message or a status code; a cause with no
 *   words still reads as one.
 * - Given a fatal error, it says what happened and what to do; the provider's words only where
 *   nobody can say what happened.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CountdownText } from "@prismshadow/penguin-library-session/web/chat/body/transcript-parts";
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
      title: notice.title,
      line: notice.countdown === null ? notice.text : notice.countdown(23),
      due: notice.text,
      presses: [notice.retryNow?.label, notice.stop?.label].filter((label) => label !== undefined),
      notice,
    };
  });

afterEach(() => vi.useRealTimers());

describe("a retry ladder's line", () => {
  it("counts down to the next attempt of the ceiling, and offers the caller's two presses", () => {
    const onRetryNow = vi.fn();
    const onStop = vi.fn();
    const zhLine = lineIn("zh", ladder(), NEXT_AT, { onRetryNow, onStop });
    expect(zhLine).toMatchObject({
      phase: "waiting",
      title: null,
      line: "模型服务暂时出了问题，23 秒后再试（第 3 次尝试）",
      due: "模型服务暂时出了问题，正在再试（第 3 次尝试）",
      presses: ["立即重试", "放弃重试"],
    });
    expect(zhLine.notice.nextAt).toBe(NEXT_AT);
    void zhLine.notice.retryNow!.onClick();
    void zhLine.notice.stop!.onClick();
    expect(onRetryNow).toHaveBeenCalledOnce();
    expect(onStop).toHaveBeenCalledOnce();
    expect(lineIn("en", ladder(), NEXT_AT, { onRetryNow, onStop })).toMatchObject({
      title: null,
      line: "The model provider is having a problem. Trying again in 23 s (attempt 3)",
      due: "The model provider is having a problem. Trying again (attempt 3)",
      presses: ["Retry now", "Stop retrying"],
    });
  });

  it("stays one notice from one attempt to the next, with both presses in place", () => {
    const presses = { onRetryNow: vi.fn(), onStop: vi.fn() };
    const steps = [
      lineIn("en", ladder(), NEXT_AT, presses),
      lineIn("en", ladder(), null, presses),
      lineIn("en", ladder({ retrying: true }), null, presses, true),
      lineIn("en", ladder({ attempt: 3 }), NEXT_AT, presses),
    ];
    expect(new Set(steps.map((step) => step.title))).toEqual(new Set([null]));
    expect(steps.map((step) => step.presses)).toEqual(
      steps.map(() => ["Retry now", "Stop retrying"]),
    );
    expect(steps.map((step) => step.notice.retryNow!.disabled)).toEqual([false, true, true, false]);
    expect(steps.map((step) => step.line.replace(/^.*problem\. /, ""))).toEqual([
      "Trying again in 23 s (attempt 3)",
      "Trying again (attempt 3)",
      "Trying again (attempt 3)",
      "Trying again in 23 s (attempt 4)",
    ]);
  });

  it.each([
    ["zh", 2, "，2 秒后再试（第 3 次尝试）", true],
    ["en", 2, "Trying again in 2 s (attempt 3)", true],
    ["zh", 119, "，119 秒后再试（第 3 次尝试）", true],
    ["en", 119, "Trying again in 119 s (attempt 3)", true],
    ["zh", 445, "，8 分钟后再试（第 3 次尝试）", false],
    ["en", 445, "Trying again in 8 min (attempt 3)", false],
    ["zh", 10_000, "，3 小时后再试（第 3 次尝试）", false],
    ["en", 10_000, "Trying again in 3 h (attempt 3)", false],
  ] as const)("is drawn as its sentence says it: %s, %i s", (lang, seconds, end, inPlace) => {
    vi.useFakeTimers({ now: NEXT_AT - seconds * 1000 });
    const drawn = inLang(lang, () =>
      renderToStaticMarkup(
        createElement(CountdownText, {
          sentence: requestNotice(ladder(), NEXT_AT, {}).countdown!,
          seconds,
          wait: NEXT_AT,
        }),
      ),
    );
    expect(drawn.replace(/<[^>]*>/g, "").slice(-end.length)).toBe(end);
    expect(drawn.includes(`>${seconds}<`)).toBe(inPlace);
  });

  it("says when it is the provider that asks to wait, and for how long", () => {
    const asked = (seconds: number, over: Partial<ReconnectItem> = {}) =>
      ladder({
        errorCode: "rate_limited",
        errorMessage: `429 {"error":{"message":"slow down"}} (Retry-After: ${seconds} s)`,
        plannedDelayMs: seconds * 1000,
        ...over,
      });
    expect(lineIn("zh", asked(90), NEXT_AT).line).toBe(
      "发给模型服务的请求太多了。它要求等 90 秒。23 秒后再试（第 3 次尝试）",
    );
    expect(lineIn("en", asked(480), NEXT_AT).line).toMatch(
      /\. It asks to wait 8 min\. Trying again in 23 s \(attempt 3\)$/,
    );
    // A long wait is counted in minutes too, and its last two in seconds.
    const { notice } = lineIn("en", asked(480), NEXT_AT);
    expect(notice.countdown!(445)).toMatch(
      /\. It asks to wait 8 min\. Trying again in 8 min \(attempt 3\)$/,
    );
    expect(notice.countdown!(119)).toMatch(/Trying again in 119 s \(attempt 3\)$/);
    expect(notice.longest!.length).toBeGreaterThanOrEqual(notice.countdown!(119).length);
    // The attempt runs: the wait is over.
    expect(lineIn("en", asked(90, { retrying: true }), null, {}, true).line).not.toContain("wait");
    // It asked for less than the ladder waits anyway.
    expect(lineIn("en", asked(1, { plannedDelayMs: 8_000 }), NEXT_AT).line).not.toContain("asks");
    // Longer than a run waits: it ended at once.
    expect(lineIn("en", asked(10_800, { attempt: 1, gaveUp: true })).line).toBe(
      "It asks to wait 3 h. Retry after that.",
    );
    expect(lineIn("zh", asked(10_800, { attempt: 1, gaveUp: true })).line).toBe(
      "它要求等 3 小时。到时再重试。",
    );
  });

  it("records that it was sent again once something came of it, and offers nothing", () => {
    const presses = { onRetryNow: vi.fn(), onStop: vi.fn() };
    expect(lineIn("zh", ladder({ retrying: true }), null, presses)).toMatchObject({
      phase: "retried",
      title: null,
      line: "模型服务暂时出了问题，已重新发送（第 3 次尝试）",
      presses: [],
    });
    expect(lineIn("en", ladder({ retrying: true })).line).toBe(
      "The model provider is having a problem. Sent again (attempt 3)",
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
      line: "已尝试 6 次。重试一次，还不行就换一个模型。",
      presses: [],
      notice: { help: { fix: "again" } },
    });
    expect(lineIn("en", gaveUp)).toMatchObject({
      title: "The model provider took too long to answer",
      line: "Tried 6 times. Retry, and if that doesn’t help, choose another model.",
    });
    expect(lineIn("en", ladder({ attempt: 1, gaveUp: true }))).toMatchObject({
      title: "The model provider is having a problem",
      line: "This usually passes. Retry in a few minutes, or choose another model.",
    });
  });

  it("never carries the provider's message, and a cause with no words still reads as one", () => {
    const line = lineIn("en", ladder({ errorMessage: "503 exploded: sk-abc123secret" })).line;
    expect(line).not.toMatch(/exploded|503/);
    const unknown = { errorCode: "something_new", errorMessage: undefined };
    expect(lineIn("en", ladder(unknown)).line).toBe("The request failed. Trying again (attempt 3)");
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

  it("says what happened and what to do, and the provider's words where nobody knows", () => {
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
      llmErrorNotice(fatal({ errorCode: undefined, errorMessage: '{"error":{"message":"boom"}}' })),
    );
    expect(unknown).toMatchObject({
      title: "The request failed",
      text: "It says: “boom”",
    });
  });

  it("asks for nothing where there is no button for it", () => {
    setActiveStrings(en);
    const fatal = (errorMessage: string) =>
      llmErrorNotice(
        { kind: "llm_error", id: 1, errorCode: "denied", errorMessage } as LlmErrorItem,
        { helps: false },
      );
    expect(fatal("403 You are not allowed to use this model")).toMatchObject({
      title: "This API key isn’t allowed to use this model",
      text: "",
    });
    expect(fatal("403 Forbidden").text).toContain("Forbidden");
    const gaveUp = ladder({ gaveUp: true, attempt: 6 });
    expect(requestNotice(gaveUp, null, {}, false, { helps: false }).text).toBe("Tried 6 times. ");
  });
});
