/**
 * A create dialog's request, which never holds the person: Cancel and Escape close the dialog at
 * once while it runs. The request can't be called back, so its end is said either way: a thing that
 * was created all the same is listed, and nobody is taken to it.
 */
import { useRef, useState } from "react";
import { failureOf } from "../../lib/failure";
import { S } from "../../lib/strings";
import { toastFailure } from "../../lib/toast-api-error";

export interface CreateRun {
  /** The person closed the dialog before the answer came. */
  left: boolean;
}

/** Says that a request failed after its dialog was closed: the form is gone, so the name is said. */
export function sayNotCreated(name: string, e: unknown, what: string): void {
  const failure = failureOf(e, { what });
  toastFailure({ ...failure, text: S.semanticId.notCreated(name, failure.text) });
}

/** `forget` drops what the form holds as unsaved: its content is on its way. */
export function useCreateRun(forget?: () => void) {
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const current = useRef<CreateRun | null>(null);
  return {
    /** A request is under way in this dialog. */
    busy,
    /** Its answer is still to come, also after the dialog was closed: no second one until then. */
    waiting,
    start: (): CreateRun => {
      const run = { left: false };
      current.current = run;
      setBusy(true);
      setWaiting(true);
      return run;
    },
    end: (run: CreateRun) => {
      setWaiting(false);
      if (current.current !== run) return;
      current.current = null;
      setBusy(false);
    },
    /** Closes through `ask` (the unsaved-changes guard), or at once by `close` while a request runs. */
    leave: (ask: () => void, close: () => void) => {
      const run = current.current;
      if (run === null) {
        ask();
        return;
      }
      run.left = true;
      current.current = null;
      setBusy(false);
      forget?.();
      close();
    },
  };
}
