// @vitest-environment jsdom
/**
 * A message sent as to an idle conversation that turns out to be answering (steer-mode.ts).
 *
 * - It goes into the run, unless the person's messages wait for its end.
 * - Given they interrupt a run, it waits: nobody asked to stop one they did not see.
 * - Given a switch is on, it waits: steering would leave out what the switch adds.
 */
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";
import { setSteerMode } from "@prismshadow/penguin-web/internal";
import { ifBusy } from "@prismshadow/penguin-library-session/web/chat/steer-mode";
import { beforeEach, expect, it } from "vitest";

beforeEach(() => stubLocalStorage());

it("goes into a run nobody saw only where messages do, and with no switch on", () => {
  expect(ifBusy([])).toEqual({ steerIfBusy: true });
  expect(ifBusy(["plan"])).toEqual({ queueIfBusy: true });
  for (const mode of ["followup", "interrupt"] as const) {
    setSteerMode(mode);
    expect(ifBusy([])).toEqual({ queueIfBusy: true });
  }
});
