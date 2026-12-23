/**
 * The apps being hidden that the server has not answered for yet, and the arrangement they go
 * back to when it refuses.
 *
 * A hidden app leaves its group at once, and a group left with one app is gone from the
 * arrangement the page stores (app-center-page.tsx), in every move made meanwhile too. So a refusal
 * puts back the arrangement from before the first of these apps was hidden. The moves made since
 * go with it, and so do their Undos: they would store an arrangement without the group. For the
 * same reason the Undo of another app hidden since stores that arrangement too.
 */
import { useRef } from "react";
import type { AppCenterLayout } from "@prismshadow/penguin-library-workbench";

interface Unanswered {
  count: number;
  /** The arrangement before the first of them. */
  before: AppCenterLayout | null;
  /** Withdraws the Undo of each move made since. */
  moves: (() => void)[];
  /** The server refused one that was in a group. */
  refused: boolean;
}

const inGroup = (layout: AppCenterLayout | null, app: string) =>
  layout?.items.some((item) => item.type === "folder" && item.apps.includes(app)) === true;

export function useHides(
  layout: AppCenterLayout | null,
  saveLayout: (layout: AppCenterLayout | null) => void,
) {
  const unanswered = useRef<Unanswered | null>(null);
  const now = useRef(layout);
  now.current = layout;
  return {
    /** A move was made; `withdraw` takes its Undo away. */
    moved: (withdraw: () => void) => void unanswered.current?.moves.push(withdraw),
    /** `app` is being hidden. */
    hiding: (app: string) => {
      const hides = (unanswered.current ??= {
        count: 0,
        before: layout,
        moves: [],
        refused: false,
      });
      hides.count += 1;
      const from = hides.moves.length > 0 ? layout : hides.before;
      let waits = true;
      const answered = () => {
        if (!waits) return;
        waits = false;
        hides.count -= 1;
        if (hides.count === 0 && unanswered.current === hides) unanswered.current = null;
      };
      return {
        answered,
        /** The person took it back: its group has it again. */
        undone: () => {
          answered();
          const back = hides.refused ? hides.before : from;
          if (inGroup(back, app)) saveLayout(back);
        },
        /** The server refused. */
        refused: () => {
          if (!waits) return;
          answered();
          if (!inGroup(hides.before, app)) return;
          hides.refused = true;
          for (const withdraw of hides.moves.splice(0)) withdraw();
          if (now.current !== hides.before) saveLayout(hides.before);
        },
      };
    },
  };
}
