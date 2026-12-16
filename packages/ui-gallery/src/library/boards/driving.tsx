/**
 * Agent 操作: what the app draws over a page it does not own while an agent operates it, from the
 * package — the agent's cursor (resting with its name alone, at work with what it is doing, the
 * ring of a click, its label moved left near the right edge), and the page while an agent drives
 * it: the operation bar floating at the top of the page the whole time (what the agent does with
 * Take control, then Hand back to Agent once the user has control, and no button with the user's
 * setting on), whose × hides it until a press on the page, and the shield over the page, whose
 * presses bring the bar in again. Each sits on a sample page. The bar is a `floating`,
 * `singleLine` notice of a fixed width: one line, its buttons in one place in all three states; the
 * cursor passes over it.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  AgentCursor,
  Button,
  DrivingShield,
  ICONS,
  Notice,
  placeAgentCursor,
} from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";

/** How often the click sample presses again, so its ring can be seen. */
const PRESS_EVERY_MS = 1_400;

/** A sample web page for the cursor, the shield and the bar to sit on. */
function SamplePage({ caption, children }: { caption: string; children?: ReactNode }) {
  const { S } = useGallery();
  const t = S.library.driving;
  return (
    <figure className="space-y-2">
      <div className="overflow-hidden rounded-md border border-line">
        <div className="relative h-44 overflow-hidden bg-canvas">
          <div className="space-y-2 p-4 text-sm text-fg">
            <p className="font-semibold">{t.pageTitle}</p>
            <p className="text-fg-muted">{t.pageLine}</p>
            <Button size="sm" variant="secondary" tabIndex={-1}>
              {t.pageAction}
            </Button>
          </div>
          {children}
        </div>
      </div>
      <figcaption className="text-xs text-fg-muted">{caption}</figcaption>
    </figure>
  );
}

/**
 * The cursor with its tip at (x, y) of its page — a negative `x` counts from the right edge — and
 * `pressing` clicks again every so often.
 */
function PlacedCursor({
  x,
  y,
  action,
  pressing = false,
}: {
  x: number;
  y: number;
  action?: string;
  pressing?: boolean;
}) {
  const { S } = useGallery();
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const width = el.parentElement?.clientWidth ?? 0;
    const at = { x: x < 0 ? width + x : x, y };
    placeAgentCursor(el, { ...at, pressed: false }, width);
    if (!pressing) return;
    const timer = window.setInterval(() => {
      placeAgentCursor(el, { ...at, pressed: false }, width);
      requestAnimationFrame(() => placeAgentCursor(el, { ...at, pressed: true }, width));
    }, PRESS_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [x, y, pressing]);
  return <AgentCursor ref={ref} name={S.library.driving.name} action={action ?? null} />;
}

/**
 * The operation bar as the browser floats it: top centre of the page, a small gap from its top
 * edge, the page's width less the gaps up to a fixed cap, over whatever lies under it.
 */
function FloatingBar({
  testId,
  presses = 0,
  userHolds = false,
  action,
  text,
  onClose,
}: {
  testId: string;
  presses?: number;
  userHolds?: boolean;
  action?: string;
  text: string;
  onClose: () => void;
}) {
  const { S } = useGallery();
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center px-1.5">
      <div
        key={presses}
        data-testid={testId}
        data-presses={presses}
        data-presence="enter"
        data-side="top"
        className="pointer-events-auto w-full max-w-[28rem]"
      >
        <Notice
          tone={userHolds ? "attention" : "neutral"}
          variant="floating"
          glyph={userHolds ? ICONS.hand : ICONS.robot}
          singleLine
          {...(action !== undefined ? { action: { label: action, onClick: () => {} } } : {})}
          dismiss={{ onClick: onClose, ariaLabel: S.library.driving.hideBar }}
        >
          {text}
        </Notice>
      </div>
    </div>
  );
}

/**
 * The page an agent drives: the shield, the bar floating over it, and the cursor over both. The ×
 * hides the bar; a press on the page brings it in again.
 */
function DrivenPage() {
  const { S } = useGallery();
  const t = S.library.driving;
  const [presses, setPresses] = useState(0);
  const [closed, setClosed] = useState(false);
  return (
    <SamplePage caption={t.watching}>
      <DrivingShield
        onPress={() => {
          setClosed(false);
          setPresses((n) => n + 1);
        }}
      />
      {!closed && (
        <FloatingBar
          testId="driving-sample-bar"
          presses={presses}
          action={t.takeControl}
          text={t.busy}
          onClose={() => setClosed(true)}
        />
      )}
      <PlacedCursor x={60} y={98} action={t.click} />
    </SamplePage>
  );
}

/** A bar with nothing to press under it: its × hides it, and the sample offers it back. */
function ClosableBar(props: {
  testId: string;
  userHolds?: boolean;
  action?: string;
  text: string;
}) {
  const [closed, setClosed] = useState(false);
  return closed ? (
    <button
      type="button"
      className="absolute left-2 top-2 text-xs text-fg-muted underline"
      onClick={() => setClosed(false)}
    >
      {props.text}
    </button>
  ) : (
    <FloatingBar {...props} onClose={() => setClosed(true)} />
  );
}

export function DrivingBoard() {
  const { S } = useGallery();
  const t = S.library.driving;
  return (
    <div className="gf-board">
      <BoardGroup title={t.cursor} aside={t.cursorHint}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SamplePage caption={t.resting}>
            <PlacedCursor x={150} y={110} />
          </SamplePage>
          <SamplePage caption={t.acting}>
            <PlacedCursor x={60} y={98} action={t.click} />
          </SamplePage>
          <SamplePage caption={t.pressed}>
            <PlacedCursor x={60} y={98} action={t.click} pressing />
          </SamplePage>
          <SamplePage caption={t.flipped}>
            <PlacedCursor x={-40} y={60} action={t.type} />
          </SamplePage>
        </div>
      </BoardGroup>
      <BoardGroup title={t.shield} aside={t.shieldHint}>
        <div className="grid gap-4 sm:grid-cols-2">
          <DrivenPage />
          <SamplePage caption={t.userHolds}>
            <ClosableBar
              testId="driving-sample-bar-user"
              userHolds
              action={t.handBack}
              text={t.userHoldsText}
            />
          </SamplePage>
          <SamplePage caption={t.shared}>
            <ClosableBar testId="driving-sample-bar-shared" text={t.busy} />
            <PlacedCursor x={60} y={98} action={t.click} />
          </SamplePage>
        </div>
      </BoardGroup>
    </div>
  );
}
