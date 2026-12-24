/**
 * Whether a conversation whose messages couldn't be read is read again without a press.
 *
 * - The server's trouble may pass, so it is; a refusal (a 409) stays one.
 * - A read that gave up on a conversation's machine (an error in the stream, no status) waits for the
 *   machine. An error this server answered with itself is asked about again there, too.
 */
import { expect, it } from "vitest";
import { ApiError } from "@prismshadow/penguin-web/internal";
import { asksAgain } from "@prismshadow/penguin-library-session/web/chat/session/use-history-failure";

const failed = (status: number, code: string) => new ApiError(status, code, "no");

it("asks again for what may pass", () => {
  expect(asksAgain(failed(500, "internal"), false)).toBe(true);
  expect(asksAgain(failed(0, "internal"), false)).toBe(true);
  expect(asksAgain(failed(409, "conflict"), false)).toBe(false);
});

it("leaves a machine's silence to its return, and asks again after this server's own error", () => {
  expect(asksAgain(failed(0, "machine_unreachable"), true)).toBe(false);
  expect(asksAgain(failed(503, "http_error"), true)).toBe(true);
  expect(asksAgain(failed(409, "conflict"), true)).toBe(false);
});
