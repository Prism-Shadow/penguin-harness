/**
 * Mid-run send mode: steer (delivered mid-run as a [user_steering] input), follow-up (queued
 * server-side until the run ends) or interrupt (the run is stopped and the message sent right
 * after the turn it cut). A preference of the account, cached in this browser under
 * `penguin.steerMode` for the composer's first render (lib/account-sync); configurable from the
 * composer's "+" menu in draft state and active sessions alike.
 */
import type { TaskCreateRequest } from "@prismshadow/penguin-server/api";
import { STEER_MODE_KEY, writeCached } from "@prismshadow/penguin-web/internal";

export type SteerMode = "steer" | "followup" | "interrupt";

export { STEER_MODE_KEY };

/** The cached mode; anything but an explicit follow-up or interrupt — absent, unknown, unreadable — is steer, the default. */
export function readSteerMode(storage?: Pick<Storage, "getItem">): SteerMode {
  try {
    const mode = (storage ?? localStorage).getItem(STEER_MODE_KEY);
    return mode === "followup" || mode === "interrupt" ? mode : "steer";
  } catch {
    return "steer";
  }
}

/**
 * What becomes of a message sent as to an idle conversation that turns out to be answering: a run
 * started elsewhere, which this page has not heard of yet. It goes where the mode sends one mid-run,
 * except that nobody asked to stop a run they did not see: then it waits for its end. So does one
 * with a switch on (`switches`), since steering would leave out what the switch adds.
 */
export function ifBusy(
  switches: readonly string[],
): Pick<TaskCreateRequest, "steerIfBusy" | "queueIfBusy"> {
  return readSteerMode() === "steer" && switches.length === 0
    ? { steerIfBusy: true }
    : { queueIfBusy: true };
}

/** A user's choice: cached here and carried to the account. */
export function writeSteerMode(mode: SteerMode): void {
  try {
    writeCached(STEER_MODE_KEY, mode);
  } catch {
    // Storage refused: the choice holds for this composer and is not kept.
  }
}
