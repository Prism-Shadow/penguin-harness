/**
 * The guide on screen: the panel, or the pill it folds into, in the page's bottom-right corner.
 *
 * - It reads the guide when it comes up and when the Project changes, and again on what may have
 *   finished a step: an event on the user channel, the window coming back, and, while it is on
 *   screen, every quarter of a minute. Nothing is read for a guide that is put away.
 * - A step's button folds the panel, so the place it lands on is clear.
 * - Where the panel does not fit without covering something (usePageCorner), the pill stands in
 *   for it. Pressing the pill there opens the panel all the same, over the page's content.
 * - Once no step is left the closing line takes its place, once, and the guide is finished.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { GuideClosing, GuidePanel, GuidePill } from "@prismshadow/penguin-ui";
import {
  subscribeUserEvents,
  useCurrentProject,
  usePageCorner,
  type PageCorner,
} from "@prismshadow/penguin-web-plugin";
import type { GuideStep, GuideStepId } from "../types";
import { changeGuide, isShown, loadGuide, resetGuide, useGuide } from "./guide-state";
import { panelStep } from "./guide-steps";
import { S } from "./strings";

/** How often the facts are read again while the guide is on screen, ms. */
const POLL_MS = 15_000;
/** Events come in bursts; one read follows them, ms. */
const SETTLE_MS = 1_500;
/** The panel works from the height of its header and one open step, in rem. */
const PANEL_PLACE = { minHeight: 11.5 };
/** How long the closing line stays unless it is closed, ms. */
const CLOSING_MS = 12_000;

/** Keeps the guide's facts current while it is on screen. */
function useFreshGuide(projectId: string | null, shown: boolean): void {
  useEffect(() => resetGuide, []);
  useEffect(() => {
    void loadGuide(projectId);
  }, [projectId]);
  useEffect(() => {
    if (!shown) return;
    const read = () => {
      if (document.visibilityState === "visible") void loadGuide(projectId);
    };
    let settling: ReturnType<typeof setTimeout> | null = null;
    const stop = subscribeUserEvents(() => {
      settling ??= setTimeout(() => {
        settling = null;
        read();
      }, SETTLE_MS);
    });
    const timer = setInterval(read, POLL_MS);
    document.addEventListener("visibilitychange", read);
    window.addEventListener("focus", read);
    return () => {
      stop();
      clearInterval(timer);
      if (settling !== null) clearTimeout(settling);
      document.removeEventListener("visibilitychange", read);
      window.removeEventListener("focus", read);
    };
  }, [projectId, shown]);
}

/** A box in the page's corner. Hidden, it keeps its size, so its place can still be told. */
function Cornered({
  boxRef,
  corner,
  wide = false,
  hidden = false,
  children,
}: {
  boxRef: RefObject<HTMLDivElement | null>;
  corner: PageCorner | null;
  /** The panel's width; else its content's. */
  wide?: boolean;
  hidden?: boolean;
  children: ReactNode;
}) {
  const away = hidden || corner === null;
  return (
    <div
      ref={boxRef}
      inert={away}
      className={`fixed flex flex-col ${wide ? "w-[22rem]" : ""} ${away ? "invisible" : ""}`}
      style={
        corner === null
          ? { right: 0, bottom: 0 }
          : {
              right: corner.right,
              bottom: corner.bottom,
              maxWidth: corner.maxWidth,
              maxHeight: corner.maxHeight,
            }
      }
    >
      {children}
    </div>
  );
}

function Pill({
  steps,
  named = false,
  onOpen,
}: {
  steps: readonly GuideStep[];
  /** It stands in for a panel the reader has not folded, so it says what it is. */
  named?: boolean;
  onOpen: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const corner = usePageCorner(box);
  const done = steps.filter((step) => step.state === "done").length;
  return (
    <Cornered boxRef={box} corner={corner}>
      <GuidePill
        done={done}
        total={steps.length}
        {...(named ? { title: S.title } : {})}
        label={S.progress(done, steps.length)}
        onOpen={onOpen}
      />
    </Cornered>
  );
}

function Closing({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const corner = usePageCorner(box);
  useEffect(() => {
    const timer = setTimeout(onClose, CLOSING_MS);
    return () => clearTimeout(timer);
  }, [onClose]);
  return (
    <Cornered boxRef={box} corner={corner} wide>
      <GuideClosing text={S.closing} onClose={onClose} closeLabel={S.close} />
    </Cornered>
  );
}

function Panel({
  steps,
  projectId,
  asked,
  onFits,
  onOpen,
}: {
  steps: readonly GuideStep[];
  projectId: string | null;
  /** The reader pressed the pill: open here even where only part of it has room. */
  asked: boolean;
  onFits: () => void;
  onOpen: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const corner = usePageCorner(box, PANEL_PLACE);
  const [chosen, setChosen] = useState<GuideStepId | null>(null);
  const fits = corner?.fits === true;
  // Once it has room again, the reader's press has served its purpose: a dock opening later folds it.
  useEffect(() => {
    if (asked && fits) onFits();
  }, [asked, fits, onFits]);
  const open =
    steps.find((step) => step.id === chosen && step.state !== "done") ??
    steps.find((step) => step.state === "todo" && step.needs === undefined) ??
    steps.find((step) => step.state === "todo");
  const shown = fits || asked;
  return (
    <>
      <Cornered boxRef={box} corner={corner} wide hidden={!shown}>
        <GuidePanel
          title={S.title}
          steps={steps.map((step) =>
            panelStep(step, {
              leave: () => void changeGuide(projectId, { view: "folded" }),
              skip: () => void changeGuide(projectId, { skip: step.id }),
            }),
          )}
          openId={open?.id ?? null}
          onOpen={(id) => setChosen(id as GuideStepId)}
          skipLabel={S.skip}
          {...(corner !== null ? { maxHeight: corner.maxHeight } : {})}
          moreLabel={S.more}
          onFold={() => void changeGuide(projectId, { view: "folded" })}
          foldLabel={S.fold}
          onClose={() => void changeGuide(projectId, { view: "closed" })}
          closeLabel={S.close}
        />
      </Cornered>
      {!shown && corner !== null && <Pill steps={steps} named onOpen={onOpen} />}
    </>
  );
}

export function GuideLayer() {
  const projectId = useCurrentProject()?.projectId ?? null;
  const { guide, reopened } = useGuide();
  const shown = guide !== null && isShown(guide);
  useFreshGuide(projectId, shown);
  const [asked, setAsked] = useState(false);
  const [closing, setClosing] = useState(false);
  const complete =
    shown &&
    guide.steps.length > 0 &&
    guide.steps.every((step) => step.state === "done" || step.state === "skipped");
  const finish = complete && !reopened;
  useEffect(() => {
    if (!finish) return;
    setClosing(true);
    void changeGuide(projectId, { view: "finished" });
  }, [finish, projectId]);
  const closed = useCallback(() => setClosing(false), []);
  const roomy = useCallback(() => setAsked(false), []);

  if (closing) return <Closing onClose={closed} />;
  if (!shown || guide.steps.length === 0 || finish) return null;
  const open = () => {
    setAsked(true);
    if (guide.view !== "open") void changeGuide(projectId, { view: "open" });
  };
  return guide.view === "open" ? (
    <Panel steps={guide.steps} projectId={projectId} asked={asked} onFits={roomy} onOpen={open} />
  ) : (
    <Pill steps={guide.steps} onOpen={open} />
  );
}
