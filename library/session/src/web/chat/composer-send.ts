/**
 * What the message box's one button does while a Task is running.
 *
 * The run always has to be stoppable: whatever this message can't be sent as leaves Stop. A box with
 * something in it is not yet a message that can go: a goal's objective is none for the turn under way,
 * and a staged `/model` waits until the conversation is idle. So Stop is what is left over here, and
 * never a disabled Send.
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
 * The button's mode while a Task runs. Idle and compacting are not this function's business:
 * a compacting Session takes its face from `isStopAction` below, and an idle one is always
 * Send, gated by the ordinary `canSend`.
 *
 * Steering is preferred over the queue when both could carry the draft, since it reaches the
 * turn already under way; the queue picks up what steering cannot — a skills-only draft, a
 * staged chip — so that "unsendable here" never costs the user Stop.
 *
 * Interrupt mode takes a whole message, like the queue, but only one meant for this Session: a
 * staged `/agent` or `/model` chip opens a conversation of its own, which has no business
 * stopping this run, so such a draft goes the queue's way (which sends the switch directly).
 */
export function midRunAction(s: MidRunComposerState): MidRunAction {
  if (s.sending) return "disabled";
  // A goal draft closes both channels; a blocked `/model` fork closes the queue
  // (see stagedSendRoute) and cannot reach steering anyway, since a staged chip rules it out.
  const open = !s.goalOn;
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
  const canQueue = open && s.canQueueChannel && s.stagedRoute !== "blocked" && s.hasContent;
  if (canQueue) return "queue";
  // Follow-up mode with a draft the queue refuses: steering is not a silent substitute for it,
  // because the two put the message in different places. Stop, as with anything unsendable.
  return "stop";
}

/**
 * Whether the button is Stop, in every state. A compaction can be stopped too, and nothing can be sent
 * while it runs, whatever the box holds.
 */
export function isStopAction(
  status: "idle" | "running" | "compacting",
  midRun: MidRunAction,
): boolean {
  if (status === "compacting") return true;
  return status === "running" && midRun === "stop";
}
