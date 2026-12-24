/**
 * Asks before a save of the settings inside it lets Agents do more (guard.ts), and says what it
 * lets through. It stands around the whole page, a backend's page included, and answers the one
 * place the settings forms store from (`SaveGuard`).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SaveGuard, type AskBeforeSave } from "../../plugin-config-card";
import { looser, type Looser } from "./guard";
import { LoosenDialog, linesOf, type LoosenQuestion } from "./loosen-dialog";
import { T } from "./strings";

/** The question's title and its yes, by what is changed. */
function wordsOf(
  what: Looser,
  update: Readonly<Record<string, unknown>>,
  named: string | undefined,
): Pick<LoosenQuestion, "title" | "yes"> {
  if (update.enabled === false) return { title: T.loosen.offTitle, yes: T.loosen.offYes };
  if (named !== undefined) return { title: T.loosen.title(named), yes: T.loosen.yes(named) };
  if (Object.keys(update).length === 1 && what.temp)
    return { title: T.loosen.tempTitle, yes: T.loosen.tempYes };
  if (Object.keys(update).length === 1 && what.drives)
    return { title: T.loosen.drivesTitle, yes: T.loosen.drivesYes };
  return { title: T.loosen.saveTitle, yes: T.loosen.saveYes };
}

export function PermissionGuard({ children }: { children: ReactNode }) {
  const [asking, setAsking] = useState<LoosenQuestion | null>(null);
  /** The question on screen, for a save that comes before it is answered. */
  const open = useRef<LoosenQuestion | null>(null);

  const ask = useCallback<AskBeforeSave>((entry, update, named) => {
    open.current?.answer(false);
    open.current = null;
    const what = looser(entry, update);
    if (what === null) return Promise.resolve(true);
    return new Promise((resolve) => {
      const question: LoosenQuestion = {
        ...wordsOf(what, update, named),
        lines: linesOf(what),
        answer: (yes) => {
          if (open.current === question) open.current = null;
          setAsking((shown) => (shown === question ? null : shown));
          resolve(yes);
        },
      };
      open.current = question;
      setAsking(question);
    });
  }, []);

  // A page that is left takes its question with it: nothing is stored.
  useEffect(() => () => open.current?.answer(false), []);

  return (
    <SaveGuard value={ask}>
      {children}
      <LoosenDialog question={asking} />
    </SaveGuard>
  );
}
