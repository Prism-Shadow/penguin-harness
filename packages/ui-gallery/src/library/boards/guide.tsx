/**
 * 新手引导: the task panel in the page's corner, from the package — live, a step's button ticking it
 * and Skip passing it; held to a short box, its body scrolling; the pill at three counts, and named
 * where it stands in for a panel without room; and the closing line. The steps here are samples:
 * which there are is the caller's.
 */
import { useState } from "react";
import { Button, GuideClosing, GuidePanel, GuidePill } from "@prismshadow/penguin-ui";
import type { GuidePanelStep, GuideStepState } from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";

type SampleId = "model" | "message" | "evolve" | "app";
const IDS: readonly SampleId[] = ["model", "message", "evolve", "app"];
const START: Record<SampleId, GuideStepState> = {
  model: "done",
  message: "skipped",
  evolve: "todo",
  app: "todo",
};
const noop = () => undefined;

function SamplePanel() {
  const { S } = useGallery();
  const t = S.library.guide;
  const [states, setStates] = useState(START);
  const [chosen, setChosen] = useState<string | null>(null);
  const move = (id: SampleId, state: GuideStepState) => setStates((s) => ({ ...s, [id]: state }));
  const steps = IDS.map((id): GuidePanelStep => {
    const [title, description, action] = t.steps[id] as [string, string, string];
    return {
      id,
      title,
      description: states[id] === "running" ? t.running : description,
      state: states[id],
      stateLabel: t.states[states[id]],
      action: {
        label: action,
        onClick: () => move(id, id === "evolve" && states[id] === "todo" ? "running" : "done"),
      },
      ...(states[id] === "todo" ? { onSkip: () => move(id, "skipped") } : {}),
      ...(id === "evolve" && states[id] === "running" ? { note: t.states.running } : {}),
      ...(id === "evolve" && states[id] === "done" ? { note: t.outcome } : {}),
    };
  });
  const open =
    steps.find((step) => step.id === chosen && step.state !== "done") ??
    steps.find((step) => step.state === "todo");
  return (
    <GuidePanel
      title={t.title}
      steps={steps}
      openId={open?.id ?? null}
      onOpen={setChosen}
      skipLabel={t.skip}
      onFold={noop}
      foldLabel={t.fold}
      onClose={noop}
      closeLabel={t.close}
    />
  );
}

export function GuideBoard() {
  const { S } = useGallery();
  const t = S.library.guide;
  const [round, setRound] = useState(0);
  return (
    <div className="gf-board">
      <BoardGroup title={t.panel} aside={t.panelHint}>
        <div className="grid justify-items-start gap-3" data-sample="guide-panel">
          <SamplePanel key={round} />
          <Button size="sm" onClick={() => setRound((n) => n + 1)}>
            {t.again}
          </Button>
        </div>
      </BoardGroup>
      <BoardGroup title={t.room}>
        <div className="flex max-h-40 flex-col items-start" data-sample="guide-short">
          <SamplePanel />
        </div>
      </BoardGroup>
      <BoardGroup title={t.pill}>
        <div className="lib-row" data-sample="guide-pill">
          {[0, 2, 5].map((done) => (
            <GuidePill key={done} done={done} total={6} label={t.progress(done, 6)} onOpen={noop} />
          ))}
          <GuidePill done={2} total={6} title={t.title} label={t.progress(2, 6)} onOpen={noop} />
        </div>
      </BoardGroup>
      <BoardGroup title={t.closing}>
        <GuideClosing text={t.end} onClose={noop} closeLabel={t.close} />
      </BoardGroup>
    </div>
  );
}
