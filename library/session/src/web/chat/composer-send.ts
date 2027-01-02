/**
 * What the composer's single action button does while a Task is running or the context is being
 * compacted.
 *
 * Pulled out of ChatInput for the same reason as `stagedSendRoute`: the decision has more
 * inputs than it looks (two send channels, a mode toggle, a staged switch, a dead model key,
 * a goal draft) and every one of them can take a channel away. Inline, that made a specific
 * mistake easy to repeat — deriving Stop from "is the composer empty" instead of "does this
 * send have anywhere to go". Those agree only while every non-empty draft is sendable, and
 * several are not: a goal objective is an objective rather than a message for the turn under
 * way, a rejected model key refuses everything, and a staged `/model` fork waits for idle.
 * Where they disagreed the button showed a permanently disabled Send *in place of* Stop, so
 * the run could not be sent to or stopped without emptying the composer first.
 *
 * Stop is therefore the fallthrough here, not a case: whatever cannot be sent leaves Stop.
 */
export type MidRunAction =
  /** Abort the running Task — the button's face whenever this draft has no send channel. */
  | "stop"
  /** Deliver text, images and file attachments to the running agent as a `[user_steering]` message. */
  | "steer"
  /** Hold the whole draft server-side and auto-send it as the next ordinary message. */
  | "queue"
  /** Stop the run and send the whole draft as the next message, right after the turn it cut. */
  | "interrupt"
  /** A send of this draft is already in flight; the button is inert until it settles. */
  | "disabled";

export interface MidRunComposerState {
  /** The context is being compacted: there is no Task under way that a message could reach. */
  compacting: boolean;
  /** A send started from this composer is in flight (ChatInput's `busy`). */
  sending: boolean;
  /** The goal chip is engaged: the body is an objective, which no mid-run channel carries. */
  goalOn: boolean;
  /** The host wired a steer channel (`onSteer`); the draft page does not. */
  canSteerChannel: boolean;
  /** The host wired a follow-up queue (`onQueueFollowUp`); the draft page does not. */
  canQueueChannel: boolean;
  /** The host wired interrupt-then-send (`onInterruptSend`); the draft page does not. */
  canInterruptChannel: boolean;
  /** Mid-run send mode is "follow-up" rather than "steer" (remembered per user). */
  followUpMode: boolean;
  /** Mid-run send mode is "interrupt" (remembered per user). */
  interruptMode: boolean;
  /** Where a staged `/agent` / `/model` chip would send this (see stagedSendRoute). */
  stagedRoute: "post" | "handoff" | "model" | "blocked";
  /** An `/agent` handoff target is staged. */
  hasHandoffTarget: boolean;
  /** A `/model` fork target is staged. */
  hasPendingModel: boolean;
  /** The body has non-whitespace text. */
  hasText: boolean;
  /** At least one image is attached. */
  hasImages: boolean;
  /** At least one file attachment is staged (steers as `[attached file: <path>]` lines, like a task's). */
  hasFiles: boolean;
  /**
   * The draft carries anything at all — text, images, file attachments, a staged switch chip
   * or selected skills. The queue takes a whole message, so this is its content rule.
   */
  hasContent: boolean;
}

/**
 * The button's mode while the Session is busy. An idle Session is not this function's business:
 * its button is always Send, gated by the ordinary `canSend`.
 *
 * While a Task runs, steering is preferred over the queue when both could carry the draft, since
 * it reaches the turn already under way; the queue picks up what steering cannot — a skills-only
 * draft, a staged chip — so that "unsendable here" never costs the user Stop.
 *
 * Interrupt mode takes a whole message, like the queue, but only one meant for this Session: a
 * staged `/agent` or `/model` chip opens a conversation of its own, which has no business
 * stopping this run, so such a draft goes the queue's way (which sends the switch directly).
 *
 * While the context is being compacted there is only the queue, whatever the remembered mode:
 * steering has no Task to go to, and an interrupt would throw the compaction away and send the
 * message into the full context.
 */
export function midRunAction(s: MidRunComposerState): MidRunAction {
  if (s.sending) return "disabled";
  // A goal draft closes both channels; a blocked `/model` fork closes the queue
  // (see stagedSendRoute) and cannot reach steering anyway, since a staged chip rules it out.
  const open = !s.goalOn;
  const canQueue = open && s.canQueueChannel && s.stagedRoute !== "blocked" && s.hasContent;
  if (s.compacting) return canQueue ? "queue" : "stop";
  const canSteer =
    open &&
    s.canSteerChannel &&
    !s.hasHandoffTarget &&
    !s.hasPendingModel &&
    (s.hasText || s.hasImages || s.hasFiles);
  if (
    s.interruptMode &&
    open &&
    s.canInterruptChannel &&
    s.stagedRoute === "post" &&
    s.hasContent
  ) {
    return "interrupt";
  }
  if (canSteer && !s.followUpMode && !s.interruptMode) return "steer";
  if (canQueue) return "queue";
  // Follow-up mode with a draft the queue refuses: steering is not a silent substitute for it,
  // because the two put the message in different places. Stop, as with anything unsendable.
  return "stop";
}

/**
 * Whether the single action button wears its Stop face, for **every** session state: while the
 * Session is busy — a Task runs or the context is being compacted, both of which the server
 * aborts on request — and this draft has nowhere to go. A busy Session never shows a disabled
 * Send in the place of Stop, and an idle one has nothing to stop.
 */
export function isStopAction(
  status: "idle" | "running" | "compacting",
  midRun: MidRunAction,
): boolean {
  return status !== "idle" && midRun === "stop";
}

/**
 * What the box holds once the server took the message `sent`, when it held `now` by then: nothing
 * of the message, and all that was typed while the request was on its way.
 */
export function textAfterSend(sent: string, now: string): string {
  return now.startsWith(sent) ? now.slice(sent.length).trimStart() : now;
}
