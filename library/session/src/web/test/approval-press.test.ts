/**
 * One press of an approval's button answers one question (chat/approval-press.ts).
 *
 * - Given an answer on its way, when the button is pressed again, then nothing more is sent.
 * - Given the answer arrived and the call was asked again, when the second press of a double click
 *   lands on the new card, then it is no answer; a press after that is one.
 * - Given another call, then its own first press counts at once.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { answerOnce } from "@prismshadow/penguin-library-session/web/chat/approval-press";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("sends one answer for a double click, also when the call is asked again in between", async () => {
  const sent: string[] = [];
  let arrives = (): void => {};
  const press = (call: string) =>
    answerOnce(call, () => {
      sent.push(call);
      return new Promise<void>((resolve) => (arrives = resolve));
    });

  const first = press("a");
  await press("a");
  expect(sent).toEqual(["a"]);

  arrives();
  await first;
  await vi.advanceTimersByTimeAsync(300);
  await press("a");
  expect(sent).toEqual(["a"]);
  void press("b");
  expect(sent).toEqual(["a", "b"]);

  await vi.advanceTimersByTimeAsync(300);
  void press("a");
  expect(sent).toEqual(["a", "b", "a"]);
});

it("takes the next press after an answer that did not arrive", async () => {
  const failed = answerOnce("c", () => Promise.reject(new Error("offline")));
  await expect(failed).rejects.toThrow("offline");
  await vi.advanceTimersByTimeAsync(500);
  const send = vi.fn(() => Promise.resolve());
  await answerOnce("c", send);
  expect(send).toHaveBeenCalledTimes(1);
});
