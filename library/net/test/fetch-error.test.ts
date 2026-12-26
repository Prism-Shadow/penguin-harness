/**
 * Unit tests for `fetchFailureText`:
 * - Given a nested undici `TypeError("fetch failed")` cause chain, returns the outermost
 *   message plus distinct underlying causes (including errno codes omitted from messages).
 * - Given an `AggregateError` cause (multi-address resolution), reports each distinct leaf
 *   error in order.
 * - Given a cyclic `cause` chain, terminates without hanging.
 */
import { describe, expect, it } from "vitest";
import { fetchFailureText } from "../src/fetch-error.js";

function errno(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

describe("fetchFailureText", () => {
  it("walks nested causes and attaches missing error codes", () => {
    expect(
      fetchFailureText(
        new TypeError("fetch failed", {
          cause: errno("getaddrinfo ENOTFOUND example.invalid", "ENOTFOUND"),
        }),
      ),
    ).toBe("fetch failed (getaddrinfo ENOTFOUND example.invalid)");

    expect(
      fetchFailureText(new TypeError("fetch failed", { cause: errno("", "ECONNRESET") })),
    ).toBe("fetch failed (ECONNRESET)");

    expect(
      fetchFailureText(
        new TypeError("fetch failed", { cause: errno("socket closed", "ECONNRESET") }),
      ),
    ).toBe("fetch failed (socket closed [ECONNRESET])");
  });

  it("flattens both root and nested AggregateError causes and deduplicates repeated layers", () => {
    const agg = new AggregateError(
      [
        errno("connect ETIMEDOUT 192.0.2.1:443", "ETIMEDOUT"),
        errno("connect ENETUNREACH 2001:db8::1:443", "ENETUNREACH"),
        errno("connect ETIMEDOUT 192.0.2.1:443", "ETIMEDOUT"),
      ],
      "",
    );
    expect(fetchFailureText(new TypeError("fetch failed", { cause: agg }))).toBe(
      "fetch failed (connect ETIMEDOUT 192.0.2.1:443; connect ENETUNREACH 2001:db8::1:443)",
    );
    expect(fetchFailureText(agg)).toBe(
      "connect ETIMEDOUT 192.0.2.1:443; connect ENETUNREACH 2001:db8::1:443",
    );
    const codedAgg = Object.assign(
      new AggregateError([errno("connect ETIMEDOUT 192.0.2.1:443", "ETIMEDOUT")], "all failed", {
        cause: errno("network down", "ENETDOWN"),
      }),
      { code: "EAGG" },
    );
    expect(fetchFailureText(codedAgg)).toBe(
      "all failed [EAGG] (connect ETIMEDOUT 192.0.2.1:443; network down [ENETDOWN])",
    );
  });

  it("terminates on a cyclic cause chain", () => {
    const a = new Error("loop");
    const b = new Error("inner", { cause: a });
    a.cause = b;
    expect(fetchFailureText(a)).toBe("loop (inner)");
  });
});
