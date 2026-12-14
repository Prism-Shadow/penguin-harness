/**
 * Agent 操作: what the app draws over a page it does not own while an agent operates it, from the
 * package — the agent's cursor (resting with its name alone, at work with what it is doing, the
 * ring of a click, its label moved left near the right edge), and the page while an agent drives
 * it: the notice strip above the page the whole time (what the agent does with Take control, then
 * Hand back to Agent once the user has control, and no button with the user's setting on) and the
 * shield over the page, whose presses bring the strip in again. Each sits on a sample page. The
 * strip is a `singleLine` notice: one line of one height in all three states.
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

/** A sample web page for the cursor and the shield to sit on, with what lies above it, if anything. */
function SamplePage({
  caption,
  above,
  children,
}: {
  caption: string;
  above?: ReactNode;
  children?: ReactNode;
}) {
  const { S } = useGallery();
  const t = S.library.driving;
  return (
    <figure className="space-y-2">
      <div className="overflow-hidden rounded-md border border-line">
        {above}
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

/** The page an agent drives: the strip above it, and the shield whose presses bring the strip in again. */
function DrivenPage() {
  const { S } = useGallery();
  const t = S.library.driving;
  const [presses, setPresses] = useState(0);
  const strip = (
    <div
      key={presses}
      data-testid="driving-sample-bar"
      data-presses={presses}
      {...(presses > 0 ? { "data-presence": "enter", "data-side": "top" } : {})}
    >
      <Notice
        tone="neutral"
        variant="strip"
        glyph={ICONS.robot}
        singleLine
        action={{ label: t.takeControl, onClick: () => {} }}
      >
        {t.busy}
      </Notice>
    </div>
  );
  return (
    <SamplePage caption={t.watching} above={strip}>
      <DrivingShield onPress={() => setPresses((n) => n + 1)} />
      <PlacedCursor x={60} y={98} action={t.click} />
    </SamplePage>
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
          <SamplePage
            caption={t.userHolds}
            above={
              <div data-testid="driving-sample-bar-user">
                <Notice
                  tone="attention"
                  variant="strip"
                  glyph={ICONS.hand}
                  singleLine
                  action={{ label: t.handBack, onClick: () => {} }}
                >
                  {t.userHoldsText}
                </Notice>
              </div>
            }
          />
          <SamplePage
            caption={t.shared}
            above={
              <div data-testid="driving-sample-bar-shared">
                <Notice tone="neutral" variant="strip" glyph={ICONS.robot} singleLine>
                  {t.busy}
                </Notice>
              </div>
            }
          >
            <PlacedCursor x={60} y={98} action={t.click} />
          </SamplePage>
        </div>
      </BoardGroup>
    </div>
  );
}
