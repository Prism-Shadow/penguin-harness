import type { TaskCreateRequest } from "@prismshadow/penguin-server/api";
import { steerModeNow } from "@prismshadow/penguin-web/internal";

/**
 * What becomes of a message sent as to an idle conversation that turns out to be answering: a run
 * started elsewhere, which this page has not heard of yet. It goes where the mode sends one mid-run,
 * except that nobody asked to stop a run they did not see: then it waits for its end. So does one
 * with a switch on (`switches`), since steering would leave out what the switch adds.
 */
export function ifBusy(
  switches: readonly string[],
): Pick<TaskCreateRequest, "steerIfBusy" | "queueIfBusy"> {
  return steerModeNow() === "steer" && switches.length === 0
    ? { steerIfBusy: true }
    : { queueIfBusy: true };
}
