/**
 * The hooks wire contract.
 *
 * - The vocabulary is closed: events are exactly `Stop` and `SessionEnd`; delivery modes are
 *   `local_buffer` and `native_log`, of which this implementation supports only `local_buffer`.
 * - `hook_id` is a bounded safe identifier: letters, digits, dot, dash and underscore, 1–64
 *   characters, starting with a letter or digit. It becomes a CLI marker and a database key, so
 *   separators, spaces and traversal are refused.
 * - `dry_run` and `purge_buffer` are booleans when present; an absent uninstall body means
 *   `purge_buffer: false` (the buffer survives an uninstall by default).
 * - Anything else is `invalid_request` in the `hook` phase, with the supported values in `details`.
 */
import { describe, expect, it } from "vitest";
import {
  HOOK_DELIVERY_MODES,
  HOOK_EVENTS,
  RsiError,
  validateHookId,
  validateHookInstallRequest,
  validateHookUninstallRequest,
} from "../src/index.js";

function refusal(run: () => unknown): RsiError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(RsiError);
    const rsiError = error as RsiError;
    expect(rsiError.code).toBe("invalid_request");
    expect(rsiError.phase).toBe("hook");
    return rsiError;
  }
  throw new Error("expected the request to be refused");
}

const base = { hook_id: "stop", event: "Stop", delivery: { mode: "local_buffer" } };

describe("hooks vocabularies", () => {
  it("freezes the two events and the two delivery modes", () => {
    expect(HOOK_EVENTS).toEqual(["Stop", "SessionEnd"]);
    expect(HOOK_DELIVERY_MODES).toEqual(["local_buffer", "native_log"]);
  });
});

describe("a valid install request", () => {
  it("accepts a Stop hook with local_buffer and returns it unchanged", () => {
    expect(validateHookInstallRequest(base)).toEqual(base);
  });

  it("accepts SessionEnd and preserves an explicit dry_run", () => {
    const body = {
      hook_id: "session-end",
      event: "SessionEnd",
      delivery: { mode: "local_buffer" },
      dry_run: true,
    };
    expect(validateHookInstallRequest(body)).toEqual(body);
  });

  it("preserves dry_run false", () => {
    expect(validateHookInstallRequest({ ...base, dry_run: false })).toEqual({
      ...base,
      dry_run: false,
    });
  });

  it("accepts a 64-character hook_id", () => {
    const hookId = "a".repeat(64);
    expect(validateHookInstallRequest({ ...base, hook_id: hookId })).toEqual({
      ...base,
      hook_id: hookId,
    });
  });

  it("accepts the full safe alphabet", () => {
    const hookId = "Session-End_2.0";
    expect(validateHookInstallRequest({ ...base, hook_id: hookId })).toEqual({
      ...base,
      hook_id: hookId,
    });
  });
});

describe("install rejections", () => {
  it("refuses a lowercase or unknown event and names the supported ones", () => {
    for (const event of ["stop", "SessionEnded", "", 7]) {
      const error = refusal(() => validateHookInstallRequest({ ...base, event }));
      expect(error.details).toEqual({ supported: ["Stop", "SessionEnd"] });
    }
    const missing = refusal(() =>
      validateHookInstallRequest({ hook_id: "stop", delivery: base.delivery }),
    );
    expect(missing.details).toEqual({ supported: ["Stop", "SessionEnd"] });
  });

  it("refuses native_log with only local_buffer supported", () => {
    const error = refusal(() =>
      validateHookInstallRequest({ ...base, delivery: { mode: "native_log" } }),
    );
    expect(error.details).toEqual({ supported: ["local_buffer"] });
  });

  it("refuses a missing delivery, a missing mode or an unknown mode", () => {
    for (const body of [
      { hook_id: "stop", event: "Stop" },
      { hook_id: "stop", event: "Stop", delivery: {} },
      { hook_id: "stop", event: "Stop", delivery: { mode: "stdio" } },
      { hook_id: "stop", event: "Stop", delivery: "local_buffer" },
    ]) {
      const error = refusal(() => validateHookInstallRequest(body));
      expect(error.details).toEqual({ supported: ["local_buffer", "native_log"] });
    }
  });

  it("refuses an unsafe hook_id", () => {
    for (const hookId of ["", ".hidden", "-x", "..", "../x", "a/b", "a b", "a".repeat(65), 42]) {
      refusal(() => validateHookInstallRequest({ ...base, hook_id: hookId }));
    }
  });

  it("refuses a non-boolean dry_run", () => {
    for (const dryRun of ["yes", 1, null]) {
      refusal(() => validateHookInstallRequest({ ...base, dry_run: dryRun }));
    }
  });

  it("refuses a body that is not a JSON object", () => {
    for (const body of [null, [], "stop", 7]) {
      refusal(() => validateHookInstallRequest(body));
    }
  });
});

describe("uninstall request", () => {
  it("defaults to keeping the buffer when no body is sent", () => {
    expect(validateHookUninstallRequest(undefined)).toEqual({ purge_buffer: false });
    expect(validateHookUninstallRequest(null)).toEqual({ purge_buffer: false });
    expect(validateHookUninstallRequest({})).toEqual({ purge_buffer: false });
  });

  it("honours an explicit purge and an explicit keep", () => {
    expect(validateHookUninstallRequest({ purge_buffer: true })).toEqual({ purge_buffer: true });
    expect(validateHookUninstallRequest({ purge_buffer: false })).toEqual({ purge_buffer: false });
  });

  it("refuses a non-boolean purge_buffer or a non-object body", () => {
    for (const body of [{ purge_buffer: "yes" }, { purge_buffer: 1 }, [], "stop"]) {
      refusal(() => validateHookUninstallRequest(body));
    }
  });
});

describe("validateHookId", () => {
  it("returns a safe id unchanged", () => {
    expect(validateHookId("stop")).toBe("stop");
    expect(validateHookId("Stop_hook.v1-x")).toBe("Stop_hook.v1-x");
  });

  it("refuses anything outside the safe alphabet", () => {
    for (const value of ["", "../x", "a/b", "a b", ".x", "a".repeat(65), undefined]) {
      refusal(() => validateHookId(value));
    }
  });
});
