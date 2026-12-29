/**
 * Messages that come back into the box: a queued one the person recalls, and those no run delivered,
 * which a stopped run or a server that ended hands back by itself. One at a time, each in front of
 * what is typed, its files with it. How a returned one is kept until the box has it, and which of
 * several windows takes it: use-returned-messages.ts.
 */
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from "react";
import type { PendingSteeringInfo, RecalledMessageResponse } from "@prismshadow/penguin-server/api";
import { filesSettled, type AttachmentTray } from "@prismshadow/penguin-web/internal";

import { mergeRecalledDraft, nextReturned, notInTray } from "../recall-draft";
import {
  ensureSessionUiSnapshot,
  resolveHealedSessionUiId,
  type SessionUiContextValue,
} from "../session-ui-state";
import { composed, onceComposed } from "../type-ahead";
import { ASK_AGAIN_MS, ASK_SOON_MS, type ReturnedMessages } from "../use-returned-messages";

/** A returned message, as far as this box has come with it. */
interface Offered {
  /** Its words once they are in the box, "" before. */
  words: string;
  /** Asked for since the server's last list. */
  asked: boolean;
  /** Another page is taking it, and the older ones after it. */
  awaited: boolean;
  /** The box has it. */
  given: boolean;
  /** The server is done with it too. */
  done: boolean;
}

export function useTakeBack({
  textareaRef,
  tray,
  text,
  goalOn,
  dropGoal,
  write,
  persistUi,
  onTextChange,
  leaving,
  returned,
  returnedSteering,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  tray: AttachmentTray;
  text: string;
  goalOn: boolean;
  dropGoal: () => void;
  /** Puts words into the box and its stored draft, and the caret at their end. */
  write: (text: string) => void;
  persistUi: SessionUiContextValue | null;
  onTextChange: ((text: string) => void) | undefined;
  /** A message is on its way out of the box: nothing is put in front of it. */
  leaving: boolean;
  returned: ReturnedMessages | undefined;
  returnedSteering: readonly PendingSteeringInfo[] | undefined;
}) {
  /** The queued message that is being taken back or sent now: the others wait. */
  const [busyId, setBusyId] = useState<string | null>(null);

  /** Puts a message in front of what is typed, below the words `above` that were sent before it. */
  const putBack = (message: RecalledMessageResponse, above?: string): string => {
    // The box's own value: something may have been typed since this render.
    const merged = mergeRecalledDraft({
      recalledText: message.text,
      currentText: textareaRef.current?.value ?? text,
      above,
      recalledFiles: message.files.length,
      goalOn,
    });
    write(merged.text);
    // A goal takes no files: it goes rather than keep them behind a Send that can't be pressed.
    if (merged.dropGoal) dropGoal();
    tray.restore(message);
    return merged.text;
  };

  /**
   * A recalled message whose conversation was left before it came. The server no longer has it, so
   * the stored draft does, until the next box of the conversation takes it.
   */
  const keepForNextBox = (
    message: RecalledMessageResponse,
    { scopeKey, sessionId }: SessionUiContextValue,
  ) => {
    const snap = ensureSessionUiSnapshot(scopeKey, resolveHealedSessionUiId(scopeKey, sessionId));
    if (!snap) return;
    const first = snap.recalled?.message;
    const { text } = mergeRecalledDraft({
      recalledText: message.text,
      currentText: snap.recalled?.text ?? snap.composer.text ?? "",
      recalledFiles: message.files.length,
      goalOn: false,
    });
    snap.recalled = {
      message: {
        ...message,
        text: [message.text, first?.text].filter(Boolean).join("\n"),
        images: [...message.images, ...(first?.images ?? [])],
        audio: [...(message.audio ?? []), ...(first?.audio ?? [])],
        files: [...message.files, ...(first?.files ?? [])],
      },
      text,
    };
    if (snap.takeRecalled) snap.takeRecalled();
    else onTextChange?.(text);
  };

  /** Recall or Interrupt on a queued row. */
  const act = async (id: string, work: () => Promise<unknown>) => {
    if (busyId !== null || leaving) return;
    setBusyId(id);
    try {
      await work();
    } finally {
      setBusyId(null);
    }
  };
  const recall = (id: string, ask: (id: string) => Promise<RecalledMessageResponse | null>) =>
    act(id, async () => {
      const message = await ask(id);
      await composed(textareaRef.current);
      if (message === null) return;
      if (textareaRef.current === null && persistUi) keepForNextBox(message, persistUi);
      else putBack(message);
    });

  const putBackRef = useRef(putBack);
  putBackRef.current = putBack;
  // Takes what `keepForNextBox` left, now or when it comes.
  useLayoutEffect(() => {
    if (persistUi === null || leaving) return undefined;
    const snap = ensureSessionUiSnapshot(persistUi.scopeKey, persistUi.sessionId);
    if (!snap) return undefined;
    const take = () =>
      onceComposed(textareaRef.current, () => {
        const { recalled } = snap;
        if (!recalled || snap.takeRecalled !== take) return;
        snap.recalled = undefined;
        // A box that began with the stored draft has its words already.
        const there = textareaRef.current?.value === recalled.text;
        putBackRef.current(there ? { ...recalled.message, text: "" } : recalled.message);
      });
    snap.takeRecalled = take;
    take();
    return () => {
      if (snap.takeRecalled === take) snap.takeRecalled = undefined;
    };
  }, [persistUi, leaving, textareaRef]);

  // —— What comes back by itself ——
  /** All that were offered here, oldest first. */
  const offered = useRef(new Map<string, Offered>());
  const list = useRef(returnedSteering);
  const [asks, askAgain] = useReducer((n: number) => n + 1, 0);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;
  const askLater = (one: Offered, ms = ASK_AGAIN_MS) =>
    window.setTimeout(() => {
      if (!mounted.current || one.done) return;
      one.asked = false;
      one.awaited = false;
      askAgain();
    }, ms);
  const awaitOther = (one: Offered) => {
    one.awaited = true;
    askLater(one);
  };
  /** The words in the box of those that were sent before `one`. */
  const wordsBefore = (one: Offered) => {
    const all = [...offered.current.values()];
    return all
      .slice(0, all.indexOf(one))
      .flatMap(({ words }) => words || [])
      .join("\n");
  };
  const take = async (
    id: string,
    one: Offered,
    { read, whereIs, putInDraft, letGo }: ReturnedMessages,
  ) => {
    if (one.done) return;
    const done = () => void (one.done = one.asked = true);
    if (!one.given && whereIs(id) !== "sent") {
      const message = await read(id);
      if (message === null) return done();
      if (message === "taken") return awaitOther(one);
      if (message === "soon") return void askLater(one, ASK_SOON_MS);
      if (message === "later") return void askLater(one);
      await filesSettled();
      await composed(textareaRef.current);
      if (!mounted.current) return;
      // Asked for again when the message that is leaving has left.
      if (leavingRef.current) return void (one.asked = false);
      const missing = notInTray(message, tray.getSnapshot());
      if (whereIs(id) === null)
        putInDraft(id, putBackRef.current({ ...message, ...missing }, wordsBefore(one)));
      // Read before a reload: its words came back with the draft, its files perhaps not yet.
      else tray.restore(missing);
      one.words = message.text;
      one.given = true;
    }
    setBusyId(null);
    await filesSettled();
    if (await letGo(id)) done();
    else askLater(one);
  };
  const takeRef = useRef(take);
  takeRef.current = take;
  useEffect(() => {
    if (!returned || leaving || busyId !== null) return;
    const all = offered.current;
    for (const { id } of returnedSteering ?? []) {
      if (!all.has(id))
        all.set(id, { words: "", asked: false, awaited: false, given: false, done: false });
    }
    if (list.current !== returnedSteering) {
      list.current = returnedSteering;
      for (const one of all.values()) {
        one.asked = one.done;
        one.awaited = false;
      }
    }
    const next = nextReturned(returnedSteering ?? [], all);
    if (!next) return;
    const one = all.get(next.id)!;
    // Before the request: one that another page has first would be asked for without end.
    one.asked = true;
    setBusyId(next.id);
    void returned
      .alone(next.id, () => takeRef.current(next.id, one, returned))
      .then((ours) => ours || awaitOther(one))
      .finally(() => setBusyId((id) => (id === next.id ? null : id)));
    // `asks` is no value read here: it asks for another look.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnedSteering, returned, leaving, busyId, asks]);

  return {
    busyId,
    putBack,
    recall,
    interrupt: (id: string, ask: (id: string) => Promise<boolean>) => act(id, () => ask(id)),
  };
}
