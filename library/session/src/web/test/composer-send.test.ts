/**
 * midRunAction: what the composer's single action button does while a Task is running or the
 * context is being compacted.
 *
 * The case this file exists for is Stop as the fallthrough — a draft the mid-run channels
 * refuse must still leave Stop. That failed twice in a row when the rule lived inline in
 * ChatInput and was written as "Stop when the composer is empty": an unsendable draft is not
 * empty, so Stop vanished behind a Send that could never enable, and the only way to abort was
 * to delete what you had typed.
 */
import { describe, expect, it } from "vitest";
import {
  isStopAction,
  midRunAction,
  textAfterSend,
  type MidRunComposerState,
} from "@prismshadow/penguin-library-session/web/chat/composer-send";

/** An active session with every channel wired, steer mode, and a one-line text draft. */
const BASE: MidRunComposerState = {
  compacting: false,
  sending: false,
  goalOn: false,
  canSteerChannel: true,
  canQueueChannel: true,
  canInterruptChannel: true,
  followUpMode: false,
  interruptMode: false,
  stagedRoute: "post",
  hasHandoffTarget: false,
  hasPendingModel: false,
  hasText: true,
  hasImages: false,
  hasFiles: false,
  hasContent: true,
};

const act = (over: Partial<MidRunComposerState> = {}) => midRunAction({ ...BASE, ...over });

/** The draft shapes that carry nothing at all. */
const EMPTY = { hasText: false, hasImages: false, hasFiles: false, hasContent: false } as const;

describe("midRunAction — steering, the preferred channel", () => {
  it("takes text, images, files, or any of them with no caption at all", () => {
    expect(act()).toBe("steer");
    expect(act({ hasText: false, hasImages: true })).toBe("steer");
    expect(act({ hasText: true, hasImages: true })).toBe("steer");
    // A file-only draft steers exactly like an image-only one (#140) — no silent fallback
    // to the queue, which used to answer it with the other channel's hint.
    expect(act({ hasText: false, hasFiles: true })).toBe("steer");
  });

  it("is skipped for a draft it cannot carry, which the queue then takes", () => {
    // Skills only: hasContent without text, images or files of its own.
    expect(act({ ...EMPTY, hasContent: true })).toBe("queue");
    // A staged switch chip: the text belongs to the conversation that switch is about to open.
    expect(act({ hasHandoffTarget: true, stagedRoute: "handoff" })).toBe("queue");
    expect(act({ hasPendingModel: true, stagedRoute: "model" })).toBe("queue");
  });

  it("is skipped in follow-up mode even when it could carry the draft", () => {
    // The two channels put the message in different places; the remembered mode decides.
    expect(act({ followUpMode: true })).toBe("queue");
  });
});

describe("midRunAction — the queue", () => {
  it("takes the whole draft, whatever it is made of", () => {
    expect(act({ followUpMode: true, ...EMPTY, hasContent: true })).toBe("queue");
  });

  it("refuses a staged /model fork while the Session is still writing its Trace", () => {
    // stagedRoute "blocked" is the fork waiting for idle (see stagedSendRoute); steering is
    // out too, since a staged chip rules it out — so the button is Stop, not a dead Send.
    expect(act({ hasPendingModel: true, stagedRoute: "blocked" })).toBe("stop");
    expect(act({ followUpMode: true, hasPendingModel: true, stagedRoute: "blocked" })).toBe("stop");
  });

  it("is unavailable on a host that wired no queue (the draft page)", () => {
    expect(act({ canQueueChannel: false, ...EMPTY, hasContent: true })).toBe("stop");
    // Steering still works there if the draft suits it.
    expect(act({ canQueueChannel: false })).toBe("steer");
  });
});

describe("midRunAction — interrupt mode", () => {
  it("takes the whole draft, whatever it is made of, instead of steering it", () => {
    expect(act({ interruptMode: true })).toBe("interrupt");
    expect(act({ interruptMode: true, ...EMPTY, hasContent: true })).toBe("interrupt");
  });

  it("leaves a staged switch to the queue: that chip opens another conversation, not this run's", () => {
    expect(act({ interruptMode: true, hasHandoffTarget: true, stagedRoute: "handoff" })).toBe(
      "queue",
    );
    expect(act({ interruptMode: true, hasPendingModel: true, stagedRoute: "model" })).toBe("queue");
  });

  it("falls back to the ordinary choice on a host that wired no interrupt", () => {
    expect(act({ interruptMode: true, canInterruptChannel: false })).toBe("queue");
  });
});

describe("midRunAction — Stop is the fallthrough, not a case", () => {
  it("an empty composer is Stop", () => {
    expect(act(EMPTY)).toBe("stop");
  });

  // The regression this file is really for: each of these is a NON-EMPTY draft that no mid-run
  // channel will take. Keyed off "is the composer empty" they produced a permanently disabled
  // Send standing where Stop should be, so the run could not be stopped from the composer.
  it("a goal objective leaves Stop — it is an objective, not a message for this turn", () => {
    expect(act({ goalOn: true })).toBe("stop");
    expect(act({ goalOn: true, followUpMode: true })).toBe("stop");
    expect(act({ goalOn: true, interruptMode: true })).toBe("stop");
    expect(act({ goalOn: true, hasImages: true })).toBe("stop");
  });

  it("a host with no channels at all leaves Stop rather than a dead Send", () => {
    expect(act({ canSteerChannel: false, canQueueChannel: false })).toBe("stop");
  });
});

describe("midRunAction — a send already in flight", () => {
  it("is inert, and never Stop: the click that started the send must not abort the run", () => {
    expect(act({ sending: true })).toBe("disabled");
    // Including once the send has cleared the draft but has not settled yet.
    expect(act({ sending: true, ...EMPTY })).toBe("disabled");
    expect(act({ sending: true, goalOn: true })).toBe("disabled");
  });
});

describe("while the context is being compacted", () => {
  const compacting = (over: Partial<MidRunComposerState> = {}) =>
    act({ compacting: true, ...over });

  it("a message queues, whatever the remembered send mode", () => {
    expect(compacting()).toBe("queue");
    expect(compacting({ followUpMode: true })).toBe("queue");
    expect(compacting({ interruptMode: true })).toBe("queue");
  });

  it("queues whatever the message is made of", () => {
    expect(compacting({ ...EMPTY, hasContent: true })).toBe("queue");
    expect(compacting({ ...EMPTY, hasContent: true, hasImages: true })).toBe("queue");
    expect(compacting({ ...EMPTY, hasContent: true, hasFiles: true })).toBe("queue");
  });

  it("leaves Stop where there is nothing to queue", () => {
    expect(compacting(EMPTY)).toBe("stop");
    expect(compacting({ goalOn: true })).toBe("stop");
    expect(compacting({ hasPendingModel: true, stagedRoute: "blocked" })).toBe("stop");
    expect(compacting({ canQueueChannel: false })).toBe("stop");
  });

  it("is inert while a send is in flight: that click must not abort the compaction", () => {
    expect(compacting({ sending: true })).toBe("disabled");
  });
});

describe("isStopAction — which session states offer Stop at all", () => {
  it.each(["running", "compacting"] as const)(
    "offers Stop while %s only where the draft has nowhere to go",
    (status) => {
      expect(isStopAction(status, "stop")).toBe(true);
      expect(isStopAction(status, "steer")).toBe(false);
      expect(isStopAction(status, "queue")).toBe(false);
      expect(isStopAction(status, "interrupt")).toBe(false);
      // A send in flight must not turn into an abort on the next click.
      expect(isStopAction(status, "disabled")).toBe(false);
    },
  );

  it("never offers Stop when idle: there is nothing to stop", () => {
    expect(isStopAction("idle", "stop")).toBe(false);
    expect(isStopAction("idle", "steer")).toBe(false);
    expect(isStopAction("idle", "disabled")).toBe(false);
  });
});

describe("textAfterSend — what the box holds once the server took the message", () => {
  it("empties a box nobody typed in meanwhile", () => {
    expect(textAfterSend("first question", "first question")).toBe("");
  });

  it("keeps what was typed behind the message while it was on its way", () => {
    expect(textAfterSend("first question", "first question\nand a second")).toBe("and a second");
  });

  it("keeps a new message typed in its place", () => {
    expect(textAfterSend("first question", "second question")).toBe("second question");
    // A message of Skills alone has no text of its own.
    expect(textAfterSend("", "second question")).toBe("second question");
  });
});
