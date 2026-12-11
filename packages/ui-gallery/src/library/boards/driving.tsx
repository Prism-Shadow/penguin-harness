/**
 * Agent 操作: what the app draws over a page it does not own while an agent operates it, from the
 * package — the agent's cursor (resting with its name alone, at work with what it is doing, the
 * ring of a click, its label moved left near the right edge), and the shield with its Take control
 * notice, at rest and as it shows with the pointer over the page. Each sits on a sample page.
 */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { AgentCursor, Button, DrivingShield, placeAgentCursor } from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";

/** How often the click sample presses again, so its ring can be seen. */
const PRESS_EVERY_MS = 1_400;

/** A sample web page for the cursor and the shield to sit on. */
function SamplePage({ caption, children }: { caption: string; children?: ReactNode }) {
  const { S } = useGallery();
  const t = S.library.driving;
  return (
    <figure className="space-y-2">
      <div className="relative h-44 overflow-hidden rounded-md border border-line bg-canvas">
        <div className="space-y-2 p-4 text-sm text-fg">
          <p className="font-semibold">{t.pageTitle}</p>
          <p className="text-fg-muted">{t.pageLine}</p>
          <Button size="sm" variant="secondary" tabIndex={-1}>
            {t.pageAction}
          </Button>
        </div>
        {children}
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

export function DrivingBoard() {
  const { S } = useGallery();
  const t = S.library.driving;
  const shield = (showNotice: boolean) => (
    <DrivingShield
      notice={t.notice}
      actionLabel={t.takeControl}
      actionHint={t.takeControlHint}
      onAction={() => {}}
      showNotice={showNotice}
    />
  );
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
          <SamplePage caption={t.watching}>
            {shield(false)}
            <PlacedCursor x={60} y={98} action={t.click} />
          </SamplePage>
          <SamplePage caption={t.hovering}>
            {shield(true)}
            <PlacedCursor x={60} y={98} action={t.click} />
          </SamplePage>
        </div>
      </BoardGroup>
    </div>
  );
}
