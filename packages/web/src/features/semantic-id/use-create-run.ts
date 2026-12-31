/**
 * A create dialog's request, which never holds the person: Cancel and Escape close the dialog at
 * once while it runs. The request can't be called back, so its end is said either way: a thing that
 * was created all the same is listed, and nobody is taken to it. One that was refused is said by its
 * name, and what was typed waits for the dialog's next opening (use-create-draft.tsx).
 */
import { useRef, useState } from "react";
import { discardUnsaved } from "@prismshadow/penguin-kit";
import { failureOf } from "../../lib/failure";
import { keepDraft } from "../../lib/kept-drafts";
import { S } from "../../lib/strings";
import { toastFailure } from "../../lib/toast-api-error";
import type { CreateDraft } from "./use-create-draft";

export interface CreateRun {
  /** The person closed the dialog before the answer came. */
  left: boolean;
  /** What the form held then, and where its next opening looks for it. */
  held?: Pick<CreateDraft<object>, "place" | "draft">;
}

/**
 * Says that a request failed after its dialog was closed, by the name that was typed, and keeps the
 * rest of it; `learned` joins that, when the failure itself told the form something.
 */
export function sayNotCreated(
  run: CreateRun,
  name: string,
  e: unknown,
  what: string,
  learned?: object,
): void {
  if (run.held !== undefined) keepDraft(run.held.place, { ...run.held.draft, ...learned });
  const failure = failureOf(e, { what });
  toastFailure({ ...failure, text: S.semanticId.notCreated(name, failure.text) });
}

/** `form`: the dialog's draft; a dialog that keeps its own passes none. */
export function useCreateRun(form?: Pick<CreateDraft<object>, "place" | "draft" | "scope">) {
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const current = useRef<CreateRun | null>(null);
  return {
    /** A request is under way in this dialog. */
    busy,
    /** Its answer is still to come, also after the dialog was closed: no second one until then. */
    waiting,
    start: (): CreateRun => {
      const run: CreateRun = { left: false };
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
      if (form !== undefined) {
        run.held = { place: form.place, draft: form.draft };
        // Its content is on its way: nothing here is unsaved.
        discardUnsaved(form.scope);
      }
      close();
    },
  };
}
