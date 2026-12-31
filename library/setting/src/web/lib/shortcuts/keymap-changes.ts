/**
 * The Keyboard page's writes to the keymap, with its one step back: how each command stood before it
 * was first changed on this visit (look-undo.ts, as the Appearance page does).
 */
import { useMemo, useState } from "react";
import {
  isOverridden,
  keymap,
  resetAll,
  resetBinding,
  setBinding,
  useKeymap,
  SHORTCUT_COMMANDS,
  type Chord,
  type CommandId,
} from "@prismshadow/penguin-web/internal";
import { remember, toRestore, type Before } from "../look-undo";

type Bindings = Record<CommandId, Chord | null>;

const bindings = (): Bindings => Object.fromEntries(keymap()) as Bindings;

export interface KeymapChanges {
  set: (id: CommandId, chord: Chord | null) => void;
  reset: (id: CommandId) => void;
  resetAll: () => void;
}

export function useKeymapChanges(): {
  change: KeymapChanges;
  /** Whether any command's keys are not as they were when the page was opened. */
  changed: boolean;
  undo: () => void;
} {
  useKeymap();
  const [before, setBefore] = useState<Before<Bindings>>({});
  const change = useMemo<KeymapChanges>(() => {
    const keep = (ids: readonly CommandId[]) => {
      const stood = bindings();
      setBefore((kept) => ids.reduce((all, id) => remember(all, id, stood), kept));
    };
    return {
      set: (id, chord) => {
        keep([id]);
        setBinding(id, chord);
      },
      reset: (id) => {
        keep([id]);
        resetBinding(id);
      },
      resetAll: () => {
        keep(SHORTCUT_COMMANDS.map(({ id }) => id).filter(isOverridden));
        resetAll();
      },
    };
  }, []);
  const back = Object.entries(toRestore(before, bindings())) as [CommandId, Chord | null][];
  return {
    change,
    changed: back.length > 0,
    undo: () => {
      for (const [id, chord] of back) setBinding(id, chord);
    },
  };
}
