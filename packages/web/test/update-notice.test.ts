/**
 * The one-time "updated to" notice's decision: it shows only when the account's record of the
 * version it last ran is older than the running one, and it never shows for an account without a
 * record — a fresh install cannot be told apart from an update it did not see.
 */
import { describe, expect, it } from "vitest";
import { updateNoticeDecision } from "../src/lib/update-notice";

describe("updateNoticeDecision", () => {
  it("announces a newer version and records it", () => {
    expect(updateNoticeDecision("0.3.0", "0.3.1")).toEqual({ show: true, record: true });
    expect(updateNoticeDecision("0.9.12", "0.10.0")).toEqual({ show: true, record: true });
  });

  it("announces each candidate and the release after them, and no candidate after its release", () => {
    expect(updateNoticeDecision("0.3.0-rc.1", "0.3.0-rc.2").show).toBe(true);
    expect(updateNoticeDecision("0.3.0-rc.2", "0.3.0").show).toBe(true);
    expect(updateNoticeDecision("0.3.0", "0.3.0-rc.2").show).toBe(false);
  });

  it("stays quiet without a record, and starts one", () => {
    for (const stored of [undefined, null, "", 3, { v: "0.3.0" }]) {
      expect(updateNoticeDecision(stored, "0.3.1")).toEqual({ show: false, record: true });
    }
  });

  it("does nothing when the version is the one already recorded", () => {
    expect(updateNoticeDecision("0.3.1", "0.3.1")).toEqual({ show: false, record: false });
  });

  it("records a downgrade or an unrecognised version without announcing it", () => {
    expect(updateNoticeDecision("0.4.0", "0.3.1")).toEqual({ show: false, record: true });
    expect(updateNoticeDecision("dev", "0.3.1")).toEqual({ show: false, record: true });
    expect(updateNoticeDecision("0.3.0", "dev")).toEqual({ show: false, record: true });
  });
});
