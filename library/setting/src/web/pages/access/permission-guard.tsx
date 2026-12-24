/**
 * Asks before a save of the settings inside it lets Agents do more (guard.ts), and says what it
 * lets through, for whom. It stands around the whole page, a backend's page included, and answers
 * the one place the settings forms store from (`SaveGuard`).
 *
 * The change is compared with what the server says at that moment, not with what the page shows:
 * another window may have tightened the default, or a save's answer may have been lost. After the
 * yes it is compared once more, since a question can stand open for long. A server that doesn't
 * say is asked about too.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSessionsIfAny } from "@prismshadow/penguin-web/internal";
import { SaveGuard, type AskBeforeSave } from "../../plugin-config-card";
import { looser, type Looser } from "./guard";
import { LoosenDialog, linesOf, type LoosenQuestion } from "./loosen-dialog";
import { T } from "./strings";

type Values = Readonly<Record<string, unknown>>;

/** The question's title and its yes, by what is changed. */
function wordsOf(
  what: Looser | null,
  update: Values,
  named: string | undefined,
): Pick<LoosenQuestion, "title" | "yes"> {
  if (update.enabled === false) return { title: T.loosen.offTitle, yes: T.loosen.offYes };
  if (named !== undefined) return { title: T.loosen.title(named), yes: T.loosen.yes(named) };
  if (Object.keys(update).length === 1 && what?.temp)
    return { title: T.loosen.tempTitle, yes: T.loosen.tempYes };
  if (Object.keys(update).length === 1 && what?.drives)
    return { title: T.loosen.drivesTitle, yes: T.loosen.drivesYes };
  return { title: T.loosen.saveTitle, yes: T.loosen.saveYes };
}

/**
 * A conversation keeps the default, the hidden paths and the temporary folder it started with. A
 * backend reads its own settings again for each command, of the conversations that are open too.
 */
const reachOf = (entry: string, where: string | null) =>
  entry === "sandbox" ? T.loosen.newOnes(where) : T.loosen.allOfThem(where);

export function PermissionGuard({ children }: { children: ReactNode }) {
  const labels = useSessionsIfAny()?.machineLabels;
  const [asking, setAsking] = useState<LoosenQuestion | null>(null);
  /** The question on screen. */
  const open = useRef<LoosenQuestion | null>(null);
  const left = useRef(false);

  const ask = useCallback<AskBeforeSave>(
    async ({ entry, values, named, machine, read }) => {
      const where = machine === null ? null : (labels?.get(machine) ?? machine);
      /** The lines a yes was given to. */
      const agreed = new Set<string>();
      for (;;) {
        const now = await read();
        // A page that is left takes its question with it: nothing is stored.
        if (left.current) return false;
        const what = now === null ? null : looser(now, values);
        const lines = now === null ? [T.loosen.unread] : what === null ? [] : linesOf(what);
        if (lines.every((line) => agreed.has(line))) return true;
        const yes = await new Promise<boolean>((resolve) => {
          const question: LoosenQuestion = {
            ...wordsOf(what, values, named),
            lines,
            reach: reachOf(entry.name, where),
            answer: (said) => {
              if (open.current === question) open.current = null;
              setAsking((shown) => (shown === question ? null : shown));
              resolve(said);
            },
          };
          open.current?.answer(false);
          open.current = question;
          setAsking(question);
        });
        if (!yes) return false;
        for (const line of lines) agreed.add(line);
      }
    },
    [labels],
  );

  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      open.current?.answer(false);
    };
  }, []);

  return (
    <SaveGuard value={ask}>
      {children}
      <LoosenDialog question={asking} />
    </SaveGuard>
  );
}
