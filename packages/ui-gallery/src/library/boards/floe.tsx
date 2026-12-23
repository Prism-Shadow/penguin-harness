/**
 * Floe: replies as solid blocks among prose. The first board is a set of whole replies, each one
 * a sample of what a model writes, with a replay that streams it in; the second is the Evolution
 * card in every state a run can end or stand in.
 */
import { useEffect, useMemo, useState } from "react";
import { A2uiActionsProvider, AssistantText, Md, toastInfo } from "@prismshadow/penguin-ui";
import type { A2uiActions } from "@prismshadow/penguin-ui";
import { FloeMarkdownProvider, FloeReply } from "@prismshadow/penguin-ui/floe";
import type { FloeReplyProps } from "@prismshadow/penguin-ui/floe";
import { streamScript } from "../../app/mock/stream-script";
import { BoardGroup, ReplayButton } from "../../foundations/shared";
import { useGallery } from "../../state";
import { evolutionSamples } from "./floe-samples";

const fill = (text: string): void => {
  toastInfo(text);
};

const ACTIONS: Readonly<Record<"zh" | "en", A2uiActions>> = {
  zh: { interactive: true, fill, lang: "zh" },
  en: { interactive: true, fill, lang: "en" },
};

/** The conversation after the reader sent what the undo button wrote, and the script ran. */
const LATER = {
  subscribe: () => () => {},
  resultOf: () => "Undone: the Agent is back at version 4 (it was 5).",
};
const UNDONE: typeof ACTIONS = {
  zh: { interactive: false, fill, fillAnytime: fill, lang: "zh", later: LATER },
  en: { interactive: false, fill, fillAnytime: fill, lang: "en", later: LATER },
};

/** The reply's body as the conversation draws it, with its Markdown. */
function Body(props: FloeReplyProps) {
  return (
    <FloeMarkdownProvider component={Md}>
      <FloeReply {...props} />
    </FloeMarkdownProvider>
  );
}

function Sample({ id, caption, reply }: { id: string; caption: string; reply: string }) {
  const { S } = useGallery();
  const [text, setText] = useState(reply);
  const [run, setRun] = useState(0);
  useEffect(() => setText(reply), [reply]);
  useEffect(() => {
    if (run === 0) return;
    const chunks = streamScript(reply, run);
    let timer = 0;
    let at = 0;
    let soFar = "";
    const next = () => {
      const chunk = chunks[at];
      if (chunk === undefined) return;
      at += 1;
      soFar += chunk.text;
      setText(soFar);
      timer = window.setTimeout(next, chunks[at]?.gap ?? 0);
    };
    setText("");
    next();
    return () => window.clearTimeout(timer);
  }, [run, reply]);
  return (
    <div data-sample={id}>
      <div className="flex items-center justify-between gap-3">
        <span className="lib-caption">{caption}</span>
        <ReplayButton label={S.foundations.replay} onClick={() => setRun((n) => n + 1)} />
      </div>
      <AssistantText text={text} streaming={text.length < reply.length} Body={Body} />
    </div>
  );
}

export function FloeBoard() {
  const { state, S } = useGallery();
  const t = S.library.floe;
  return (
    <div className="lib-board">
      <A2uiActionsProvider value={ACTIONS[state.lang]}>
        <BoardGroup title={t.replies} aside={t.repliesHint}>
          <div className="lib-stack lib-stack-wide">
            {t.samples.map((sample) => (
              <Sample key={sample.id} {...sample} />
            ))}
          </div>
        </BoardGroup>
      </A2uiActionsProvider>
    </div>
  );
}

export function EvolutionBoard() {
  const { state, S } = useGallery();
  const t = S.library.floe;
  const samples = useMemo(() => evolutionSamples(t), [t]);
  return (
    <div className="lib-board">
      <BoardGroup title={t.evolution} aside={t.evolutionHint}>
        <div className="lib-stack lib-stack-wide">
          {samples.map(({ undone = false, ...sample }) => (
            <A2uiActionsProvider key={sample.id} value={(undone ? UNDONE : ACTIONS)[state.lang]}>
              <Sample {...sample} />
            </A2uiActionsProvider>
          ))}
        </div>
      </BoardGroup>
    </div>
  );
}
