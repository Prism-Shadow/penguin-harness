/**
 * The board of Sessions: what each is for, how it stands and the one thing to do about it, in the
 * columns people think in (needs you, in progress, to check, done). An empty column is left out,
 * and columns stand under each other where the plate is narrow. A title is the link to its
 * Session and opens as every link of the reply does.
 *
 * Presentational: who has the live data gives the Sessions and what the actions do. An answer and
 * a continuation go to the composer (`useFloeHost`), so that the user says them.
 */
import { useState } from "react";
import type { ReactElement } from "react";
import { ICON_SIZE } from "../../../../icon-scale";
import { GlyphIcon } from "../../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../../icons/icons";
import { Spinner } from "../../../icons/spinner/spinner";
import { Button, buttonClass } from "../../../actions/button/button";
import { useProseLinkResolver } from "../../prose/prose-links";
import { useFloeHost } from "../host";
import { FloeInside, Plate } from "../plate";
import { TONE_INK } from "../tone";
import { COLUMN_FOLD, actionsOf, columnsOf, folderName } from "./board-model";
import type { BoardAction, BoardColumn, BoardSession, SessionState } from "./board-model";
import { BOARD_STRINGS } from "./strings";

const MARK: Readonly<Record<SessionState, { glyph: string | null; ink: string }>> = {
  new: { glyph: ICONS.clock, ink: "text-fg-muted" },
  working: { glyph: null, ink: "text-fg-muted" },
  approval: { glyph: ICONS.hand, ink: TONE_INK.warning },
  question: { glyph: ICONS.helpCircle, ink: TONE_INK.warning },
  done: { glyph: ICONS.checkCircle, ink: TONE_INK.success },
  checked: { glyph: ICONS.check, ink: "text-fg-muted" },
  failed: { glyph: ICONS.xCircle, ink: TONE_INK.danger },
  cut_off: { glyph: ICONS.alertCircle, ink: TONE_INK.danger },
  stopped: { glyph: ICONS.stopCircle, ink: "text-fg-muted" },
  unreported: { glyph: ICONS.info, ink: TONE_INK.warning },
  gone: { glyph: ICONS.trash, ink: "text-fg-muted" },
};

export interface SessionBoardProps {
  title?: string;
  /** It is the body of a side panel, whose tab names it: no plate and no title of its own. */
  pane?: boolean;
  /** Undefined while they are read for the first time. */
  sessions: readonly BoardSession[] | undefined;
  /** The last reading failed: the board says that it is not up to date. */
  stale?: boolean;
  onRetry?: () => void;
  /** Where a Session opens. */
  href: (id: string) => string;
  /** How long ago, in the surface's own words. */
  ago: (iso: string) => string;
  onStop: (id: string) => Promise<void>;
  onCheck: (id: string) => Promise<void>;
}

export function SessionBoard(props: SessionBoardProps): ReactElement {
  const { title, pane = false, sessions, stale = false, onRetry } = props;
  const t = BOARD_STRINGS[useFloeHost().lang];
  const board = (
    <Plate
      kind="Sessions"
      {...(pane ? { label: t.title } : { title: title ?? t.title })}
      busy={sessions === undefined}
      {...(stale
        ? {
            foot: (
              <>
                <span>{t.stale}</span>
                <Button variant="link" size="sm" onClick={onRetry}>
                  {t.retry}
                </Button>
              </>
            ),
          }
        : {})}
    >
      {sessions === undefined ? (
        !stale && <p className="text-fg-muted">{t.loading}</p>
      ) : sessions.length === 0 ? (
        <p className="text-fg-muted">{t.empty}</p>
      ) : (
        <div className="floe-board">
          {columnsOf(sessions).map((each) => (
            <Column key={each.column} {...props} {...each} />
          ))}
        </div>
      )}
    </Plate>
  );
  return pane ? (
    <div className="floe floe-board-pane text-sm text-fg">
      <FloeInside>{board}</FloeInside>
    </div>
  ) : (
    board
  );
}

function Column({
  column,
  sessions,
  ...board
}: SessionBoardProps & { column: BoardColumn; sessions: readonly BoardSession[] }) {
  const t = BOARD_STRINGS[useFloeHost().lang];
  const [all, setAll] = useState(false);
  const fold = COLUMN_FOLD[column];
  // One left over is shown rather than announced.
  const folds = sessions.length > fold + 1;
  const shown = all || !folds ? sessions : sessions.slice(0, fold);
  return (
    <section aria-label={t.column[column]} className="floe-board-column">
      <h4 className="floe-board-head">
        {t.column[column]} <span className="font-normal text-fg-muted">{sessions.length}</span>
      </h4>
      <ul className="floe-board-list">
        {shown.map((session) => (
          <Entry key={session.id} {...board} session={session} />
        ))}
      </ul>
      {folds && (
        <Button variant="link" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t.fewer : t.more(sessions.length - fold)}
        </Button>
      )}
    </section>
  );
}

function Entry({
  session,
  href,
  ago,
  onStop,
  onCheck,
}: Omit<SessionBoardProps, "sessions"> & { session: BoardSession }) {
  const { lang, interactive, fill, fillAnytime } = useFloeHost();
  const t = BOARD_STRINGS[lang];
  const linkTo = useProseLinkResolver();
  const [busy, setBusy] = useState(false);
  const { id, state, line, at, folder, workspace, archived } = session;
  const title = session.title ?? t.untitled;
  const mark = MARK[state];
  const write = interactive ? fill : fillAnytime;

  const run = (action: () => Promise<void>) => {
    setBusy(true);
    void action().finally(() => setBusy(false));
  };
  const button = (action: BoardAction) => {
    if (action === "decide") {
      return (
        <a
          key={action}
          className={buttonClass("secondary", "xs")}
          href={href(id)}
          {...linkTo(href(id))}
        >
          {t.action.decide}
        </a>
      );
    }
    if ((action === "answer" || action === "resume") && write === undefined) return null;
    const act = {
      answer: () => write?.(t.answer(title)),
      resume: () => write?.(t.resume(title)),
      stop: () => run(() => onStop(id)),
      check: () => run(() => onCheck(id)),
    }[action];
    return (
      <Button key={action} size="xs" disabled={busy} onClick={act}>
        {t.action[action]}
      </Button>
    );
  };
  const actions = actionsOf(session).map(button);

  return (
    <li className="floe-board-entry" data-state={state}>
      {state === "gone" ? (
        <span className="floe-board-title text-fg-muted">{title}</span>
      ) : (
        <a
          className="floe-board-title text-link hover:text-link-hover"
          href={href(id)}
          {...linkTo(href(id))}
        >
          {title}
        </a>
      )}
      <span className={`floe-board-state ${mark.ink}`}>
        {mark.glyph === null ? (
          <Spinner size="sm" label={t.state[state]} />
        ) : (
          <GlyphIcon d={mark.glyph} size={ICON_SIZE.rowMark} />
        )}
        <span>{t.state[state]}</span>
        {at !== undefined && <span className="text-fg-muted">{ago(at)}</span>}
        {archived === true && <span className="text-fg-muted">{t.archived}</span>}
        {folder !== undefined && (
          <span className="floe-board-folder" title={workspace}>
            {folderName(folder)}
          </span>
        )}
      </span>
      {line !== undefined && <span className="floe-board-line">{line}</span>}
      {actions.some((action) => action !== null) && (
        <span className="floe-board-actions">{actions}</span>
      )}
    </li>
  );
}

/** Where a conversation's board is named again: how things stand in one line, and the way to it. */
export function SessionBoardJump({
  sessions,
  onJump,
}: {
  sessions: readonly BoardSession[] | undefined;
  onJump: () => void;
}): ReactElement {
  const t = BOARD_STRINGS[useFloeHost().lang];
  const counts = columnsOf(sessions ?? []).map(({ column, sessions: own }) =>
    t.count(t.column[column], own.length),
  );
  return (
    <p data-floe="SessionsJump" className="floe-board-jump">
      {counts.map((count) => (
        <span key={count}>{count}</span>
      ))}
      <Button variant="link" size="sm" onClick={onJump}>
        {t.jump}
      </Button>
    </p>
  );
}
