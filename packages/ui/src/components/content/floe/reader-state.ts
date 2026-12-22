/**
 * What the reader has changed in one reply: a moved slider, a picked option, a form half filled
 * in. It is a map of state names to values laid over what the reply declares, so nothing the
 * model still streams can put a control back where it was.
 *
 * It is kept across a reload the way an A2UI answer is, in the store the host hands the open
 * question (`drafts`), under the conversation and a hash of the reply's text. The hash exists only
 * once the reply is whole: until then the changes live in this component, and they are written
 * the moment the reply ends. A reply that is no longer the open question neither reads nor writes
 * the store; it shows the answers it reads back from the message that answered it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { readAnswers } from "@prismshadow/floe";
import type { FloeDoc, FloeValue } from "@prismshadow/floe";
import { blockHash } from "../a2ui/draft";
import { useFloeHost } from "./host";

export type FloeChanges = Readonly<Record<string, FloeValue>>;

const NONE: FloeChanges = {};

/** What the store holds, as far as it is a map of the names this reply declares. */
export function restoreChanges(saved: unknown, doc: FloeDoc): FloeChanges {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return NONE;
  const known = new Set(doc.state.filter((entry) => !entry.computed).map((entry) => entry.name));
  const kept = Object.entries(saved as Record<string, FloeValue>).filter(([name]) =>
    known.has(name),
  );
  return kept.length === 0 ? NONE : Object.fromEntries(kept);
}

export function useReaderState(
  doc: FloeDoc,
  text: string,
): [FloeChanges, (patch: FloeChanges) => void] {
  const { interactive, drafts, draftScope, answeredWith, lang } = useFloeHost();
  const [changes, setChanges] = useState<FloeChanges>(NONE);
  const key = useMemo(
    () =>
      doc.done &&
      interactive &&
      drafts !== undefined &&
      draftScope !== undefined &&
      doc.state.length > 0
        ? `${draftScope}:${blockHash(text)}`
        : null,
    [doc, text, interactive, drafts, draftScope],
  );

  // The entry is read once per key, and only under what the reader has already changed here.
  const [loaded, setLoaded] = useState<string | null>(null);
  if (key !== null && key !== loaded && drafts !== undefined) {
    setLoaded(key);
    let saved: unknown;
    try {
      saved = drafts.load(key);
    } catch {
      saved = undefined;
    }
    const restored = restoreChanges(saved, doc);
    if (restored !== NONE) setChanges((current) => ({ ...restored, ...current }));
  }

  const written = useRef<FloeChanges>(NONE);
  useEffect(() => {
    if (key === null || drafts === undefined || changes === NONE || changes === written.current) {
      return;
    }
    written.current = changes;
    try {
      drafts.save(key, changes);
    } catch {
      // The store refused: the values stay on screen, they are just not kept.
    }
  }, [key, drafts, changes]);

  const answers = useMemo(
    () =>
      !interactive && answeredWith !== undefined && doc.state.length > 0
        ? readAnswers(doc, answeredWith, lang)
        : NONE,
    [interactive, answeredWith, doc, lang],
  );
  const shown = useMemo(
    () => (Object.keys(answers).length === 0 ? changes : { ...answers, ...changes }),
    [answers, changes],
  );
  const change = useCallback(
    (patch: FloeChanges) => setChanges((current) => ({ ...current, ...patch })),
    [],
  );
  return [shown, change];
}
