/**
 * The details card's background-process list (features/chat/process-list.ts).
 */
import { describe, expect, it } from "vitest";
import { ApiError } from "@prismshadow/penguin-web/internal";
import {
  exitedProcessIds,
  reportableProcessFailure,
} from "@prismshadow/penguin-library-session/web/chat/process-list";

const row = (processId: string, running: boolean) => ({ processId, running });

const rejected = (reason: unknown): PromiseSettledResult<unknown> => ({
  status: "rejected",
  reason,
});

describe("exitedProcessIds", () => {
  it("never picks a running entry, so a list with nothing exited offers nothing to clear", () => {
    expect(exitedProcessIds([row("p1", true), row("p2", true)])).toEqual([]);
    expect(exitedProcessIds([])).toEqual([]);
  });
});

describe("reportableProcessFailure", () => {
  const REMOVE_STALE = [404, 409];

  it("reports the first other failure once, however many requests it failed", () => {
    const denied = new ApiError(401, "unauthorized", "first");
    const deniedAgain = new ApiError(401, "unauthorized", "second");
    const failure = reportableProcessFailure(
      [
        rejected(new ApiError(404, "process_not_found", "gone")),
        rejected(denied),
        rejected(deniedAgain),
      ],
      REMOVE_STALE,
    );
    expect(failure).toEqual({ error: denied });
  });
});
