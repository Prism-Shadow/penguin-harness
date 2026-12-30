/**
 * What a conversation's box holds beyond its page's life: a conversation goes off the page while
 * others are read, and its text, quotations, goal, caret and staged files wait for its next box in
 * the page's UI state (session-ui-state.ts).
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  AttachmentTray,
  type ComposerReference,
  type DraftUploads,
} from "@prismshadow/penguin-web/internal";

import {
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  isSessionUiHealed,
  readSessionUiSnapshot,
  resolveHealedSessionUiId,
  useSessionUiContext,
  type SessionComposerUiState,
  type SessionUiContextValue,
} from "../session-ui-state";
import { useKeptFiles } from "../use-kept-files";

export interface BoxMemory {
  /** Where this box is remembered; null when it isn't (a draft, a subagent). */
  ui: SessionUiContextValue | null;
  /** What the last box of the conversation left. */
  saved: SessionComposerUiState | undefined;
  /**
   * The id the conversation `of` is remembered under by now; null once it was deleted, after which
   * nothing may be written for it.
   */
  idNow: (of: SessionUiContextValue) => string | null;
}

export function useBoxMemory(sessionId: string | undefined, remembers: boolean): BoxMemory {
  const context = useSessionUiContext();
  const ui =
    remembers && sessionId !== undefined && context?.sessionId === sessionId ? context : null;
  const generation = useRef<{ id: string | null; gen: number } | null>(null);
  const id = ui?.sessionId ?? null;
  if (generation.current === null || generation.current.id !== id)
    generation.current = { id, gen: id === null ? 0 : getSessionReleaseGen(id) };
  return {
    ui,
    saved: ui ? readSessionUiSnapshot(ui.scopeKey, ui.sessionId)?.composer : undefined,
    idNow: ({ scopeKey, sessionId }) => {
      const now = resolveHealedSessionUiId(scopeKey, sessionId);
      return now !== null && getSessionReleaseGen(now) === generation.current!.gen ? now : null;
    },
  };
}

/** The box's staged images and files. */
export interface BoxTray {
  tray: AttachmentTray;
  /** Gives the tray to another conversation, which disposes of it, and stages into a new one. */
  give: () => AttachmentTray;
  /** The tray goes on with the conversation (sent-draft.ts `passOn`), which keeps it from then on. */
  letGo: () => void;
}

/**
 * A draft's tray is kept by its store (draft-uploads.ts), so its uploads carry on while it is
 * parked. A conversation's waits for its next box when it holds something; any other goes with the
 * box.
 */
export function useBoxTray(
  { ui, saved, idNow }: BoxMemory,
  draftUploads: DraftUploads | undefined,
  keepFor: string | undefined,
  onLeave: ((tray: AttachmentTray) => boolean) | undefined,
  /** A recording under way still comes to this tray when the page goes. */
  isRecording: RefObject<() => boolean>,
): BoxTray {
  const [tray, setTray] = useState(() => draftUploads?.tray ?? saved?.tray ?? new AttachmentTray());
  const given = useRef<AttachmentTray | null>(null);
  const gone = useRef(false);
  const latest = useRef({ ui, idNow, onLeave });
  latest.current = { ui, idNow, onLeave };
  useEffect(() => {
    if (draftUploads?.tray === tray) return undefined;
    return () => {
      if (gone.current) return;
      const { ui, idNow, onLeave } = latest.current;
      const isGiven = given.current === tray;
      if (!isGiven && onLeave?.(tray)) return;
      if (ui !== null) {
        const id = idNow(ui);
        const keeps = !isGiven && id !== null && (!tray.isEmpty || isRecording.current());
        const composer = keeps ? ensureSessionUiSnapshot(ui.scopeKey, id)?.composer : undefined;
        if (composer && (composer.tray === undefined || composer.tray === tray)) {
          composer.tray = tray;
          return;
        }
        const at = resolveHealedSessionUiId(ui.scopeKey, ui.sessionId);
        const left = readSessionUiSnapshot(ui.scopeKey, at)?.composer;
        if (left?.tray === tray) left.tray = undefined;
      }
      if (!isGiven) tray.dispose();
    };
  }, [tray, draftUploads, isRecording]);
  useKeptFiles(tray, draftUploads ? undefined : keepFor);
  // Back at a message that waited for a day: its files are uploaded again before anyone presses Send.
  useEffect(() => tray.renew(), [tray]);
  return {
    tray,
    give: () => {
      given.current = tray;
      setTray(new AttachmentTray());
      return tray;
    },
    letGo: () => void (gone.current = true),
  };
}

/** What the box holds beside its files, as it stands now. */
export interface BoxContent {
  text: string;
  references: ComposerReference[];
  selectedSkills: string[];
  goalOn: boolean;
  goalBudgetText: string;
}

/** Leaves the box's content and its caret to the conversation's next box. */
export function useRememberBox(
  { ui, idNow }: BoxMemory,
  content: RefObject<BoxContent>,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
): void {
  const idNowRef = useRef(idNow);
  idNowRef.current = idNow;
  useLayoutEffect(() => {
    if (ui === null) return undefined;
    const { scopeKey, sessionId } = ui;
    const generation = getSessionReleaseGen(sessionId);
    const mountedBox = textareaRef.current;
    return () => {
      if (getSessionReleaseGen(sessionId) !== generation) return;
      const id = isSessionUiHealed(scopeKey, sessionId) ? idNowRef.current(ui) : sessionId;
      if (id === null) return;
      const { text, references, goalOn, goalBudgetText } = content.current;
      const isEmpty = text === "" && references.length === 0 && !goalOn && goalBudgetText === "";
      const composer = (isEmpty ? readSessionUiSnapshot : ensureSessionUiSnapshot)(
        scopeKey,
        id,
      )?.composer;
      if (!composer) return;
      const box = textareaRef.current ?? mountedBox;
      composer.text = isEmpty ? undefined : text;
      composer.references = references.length > 0 ? [...references] : undefined;
      composer.goalOn = goalOn || undefined;
      composer.goalBudgetText = goalBudgetText || undefined;
      if (isEmpty) composer.selection = undefined;
      else if (box)
        composer.selection = {
          start: box.selectionStart ?? text.length,
          end: box.selectionEnd ?? text.length,
          direction: box.selectionDirection,
          top: box.scrollTop,
        };
    };
  }, [ui, content, textareaRef]);
}

/**
 * The caret where the last box left it, else at the end. Once: a page that was only hidden runs its
 * effects again, and its box kept its caret.
 */
export function useSavedCaret(
  { saved }: BoxMemory,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  setCaret: (at: number) => void,
): void {
  const selection = useRef(saved?.selection);
  const isPlaced = useRef(false);
  useEffect(() => {
    const box = textareaRef.current;
    if (box === null || isPlaced.current) return;
    isPlaced.current = true;
    const { length } = box.value;
    if (length === 0) return;
    const { start = length, end = length, direction, top } = selection.current ?? {};
    box.setSelectionRange(Math.min(start, length), Math.min(end, length), direction);
    box.scrollTop = top ?? box.scrollHeight;
    setCaret(Math.min(end, length));
  }, [textareaRef, setCaret]);
}
