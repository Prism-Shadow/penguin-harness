/**
 * The board of Sessions as a reply shows it, with 1, 5 and 20 of them, and at its edges: while it
 * is read, when an update failed, the line where the board is named a second time, the button of a
 * conversation's toolbar that opens it, and the board in the side panel.
 */
import { useEffect, useMemo, useState } from "react";
import { A2uiActionsProvider, ICONS, PanelsToolbar, toastInfo } from "@prismshadow/penguin-ui";
import { SessionBoard, SessionBoardJump } from "@prismshadow/penguin-ui/floe";
import type { BoardSession, SessionState } from "@prismshadow/penguin-ui/floe";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";
import type { GalleryStrings } from "../../strings";

const fill = (text: string): void => {
  toastInfo(text);
};

/** Five in a state of their own first, then the usual mix of a busy day. */
const STATES: readonly SessionState[] = [
  "question",
  "done",
  "failed",
  "working",
  "checked",
  "working",
  "approval",
  "done",
  "checked",
  "stopped",
  "working",
  "unreported",
  "cut_off",
  "checked",
  "working",
  "done",
  "checked",
  "new",
  "checked",
  "working",
];
type Words = GalleryStrings["library"]["sessions"];

const sessionsOf = (t: Words, count: number): BoardSession[] =>
  STATES.slice(0, count).map((state, i) => {
    const { title, folder } = t.tasks[i % t.tasks.length]!;
    const line = { question: t.asks, done: t.finished, checked: t.finished, failed: t.broke }[
      state as string
    ];
    return {
      id: String(i),
      title,
      folder,
      workspace: folder,
      state,
      ...(state === "new" ? {} : { at: String(999 - i * 4) }),
      ...(line !== undefined ? { line } : {}),
    };
  });

function Sample({ caption, count }: { caption: string; count: number }) {
  const { S } = useGallery();
  const t = S.library.sessions;
  const made = useMemo(() => sessionsOf(t, count), [t, count]);
  const [sessions, setSessions] = useState(made);
  useEffect(() => setSessions(made), [made]);
  const become = (state: SessionState) => (id: string) => {
    setSessions((now) => now.map((each) => (each.id === id ? { ...each, state } : each)));
    return Promise.resolve();
  };
  return (
    <div data-sample={`sessions-${count}`}>
      <span className="lib-caption">{caption}</span>
      <SessionBoard
        sessions={sessions}
        href={(id) => `#session-${id}`}
        ago={(at) => t.minutes(1001 - Number(at))}
        onStop={become("stopped")}
        onCheck={become("checked")}
      />
    </div>
  );
}

export function SessionsBoard() {
  const { state, S } = useGallery();
  const t = S.library.sessions;
  const edge = {
    href: (id: string) => `#session-${id}`,
    ago: (at: string) => t.minutes(1001 - Number(at)),
    onStop: () => Promise.resolve(),
    onCheck: () => Promise.resolve(),
  };
  return (
    <div className="lib-board">
      <BoardGroup title={S.library.topics.sessions.title} aside={t.hint}>
        <A2uiActionsProvider value={{ interactive: true, fill, lang: state.lang }}>
          <div className="lib-stack lib-stack-wide">
            <Sample caption={t.one} count={1} />
            <Sample caption={t.five} count={5} />
            <Sample caption={t.twenty} count={20} />
            <div>
              <span className="lib-caption">{t.again}</span>
              <SessionBoardJump sessions={sessionsOf(t, 5)} onJump={() => {}} />
            </div>
            <div>
              <span className="lib-caption">{t.loading}</span>
              <SessionBoard {...edge} sessions={undefined} />
            </div>
            <div>
              <span className="lib-caption">{t.stale}</span>
              <SessionBoard {...edge} sessions={sessionsOf(t, 1)} stale onRetry={() => {}} />
            </div>
            <div>
              <span className="lib-caption">{t.button}</span>
              <div className="flex gap-4">
                {[0, 2, 120].map((count) => (
                  <PanelsToolbar
                    key={count}
                    toggles={[
                      {
                        key: `sessions-${count}`,
                        label: S.library.topics.sessions.title,
                        glyph: ICONS.kanban,
                        active: count === 2,
                        count,
                        onToggle: () => {},
                      },
                    ]}
                  />
                ))}
              </div>
            </div>
            <div>
              <span className="lib-caption">{t.pane}</span>
              <div className="h-[34rem] w-[26rem] max-w-full border border-line">
                <SessionBoard {...edge} pane sessions={sessionsOf(t, 20)} />
              </div>
            </div>
          </div>
        </A2uiActionsProvider>
      </BoardGroup>
    </div>
  );
}
