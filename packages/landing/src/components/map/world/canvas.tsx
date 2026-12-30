/**
 * A sheet that lies whole in its window and can be moved and enlarged: by dragging, with the
 * buttons, with two fingers, or with the wheel while Ctrl or Cmd is held. The wheel by itself
 * scrolls the page. Where the window is too narrow for the sheet at a readable size, the sheet
 * flows down the page like any other part (`data-flow`), and none of this is there.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";

/** The sheet's own width, and the smallest scale at which its smallest text is 12 px. */
const WIDTH = 1520;
const SMALLEST = 0.86;
const LARGEST = 3;
const STEP = 1.35;
/** A pointer that moves less than this has clicked. */
const STILL = 4;

interface View {
  scale: number;
  x: number;
  y: number;
}

export function Canvas({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const view = useRef<View>({ scale: 1, x: 0, y: 0 });
  /** The scale at which the whole sheet fits. */
  const whole = useRef(1);
  const moved = useRef(false);
  const [flow, setFlow] = useState(false);
  const [near, setNear] = useState(false);

  const show = useCallback((next: View) => {
    const { clientWidth: width, clientHeight: height } = stage.current!;
    const { offsetWidth, offsetHeight } = sheet.current!;
    // It cannot be lost: along each side it either covers the window or stands in its middle.
    const hold = (at: number, room: number, size: number) =>
      size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, at));
    const scale = Math.min(LARGEST, Math.max(whole.current, next.scale));
    view.current = {
      scale,
      x: hold(next.x, width, offsetWidth * scale),
      y: hold(next.y, height, offsetHeight * scale),
    };
    sheet.current!.style.transform = `translate(${view.current.x}px, ${view.current.y}px) scale(${scale})`;
    setNear(scale > whole.current * 1.01);
  }, []);

  const zoom = useCallback(
    (by: number, at?: { x: number; y: number }) => {
      const { scale, x, y } = view.current;
      const next = Math.min(LARGEST, Math.max(whole.current, scale * by));
      const { clientWidth, clientHeight } = stage.current!;
      const point = at ?? { x: clientWidth / 2, y: clientHeight / 2 };
      moved.current = next > whole.current;
      show({
        scale: next,
        x: point.x - ((point.x - x) * next) / scale,
        y: point.y - ((point.y - y) * next) / scale,
      });
    },
    [show],
  );

  const fit = useCallback(() => {
    const window = stage.current!;
    const narrow = window.clientWidth < WIDTH * SMALLEST;
    setFlow(narrow);
    if (narrow) {
      sheet.current!.style.transform = "";
      window.style.height = "";
      return;
    }
    const height = sheet.current!.offsetHeight;
    // The site's bar and a little air stay beside it.
    const room = document.documentElement.clientHeight - 88;
    const scale = Math.max(SMALLEST, Math.min(window.clientWidth / WIDTH, room / height));
    window.style.height = `${Math.round(height * scale)}px`;
    whole.current = scale;
    show(moved.current ? view.current : { scale, x: 0, y: 0 });
  }, [show]);

  useLayoutEffect(() => {
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage.current!);
    observer.observe(sheet.current!);
    window.addEventListener("resize", fit);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [fit, flow]);

  useEffect(() => {
    if (flow) return;
    const on = stage.current!;
    const at = (event: { clientX: number; clientY: number }) => {
      const { left, top } = on.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoom(Math.exp(-event.deltaY / 300), at(event));
    };
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      if (fingers.size === 0) travelled = 0;
      fingers.set(event.pointerId, at(event));
    };
    const onMove = (event: PointerEvent) => {
      const last = fingers.get(event.pointerId);
      if (!last) return;
      const now = at(event);
      const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1];
      fingers.set(event.pointerId, now);
      travelled += Math.hypot(now.x - last.x, now.y - last.y);
      if (travelled < STILL) return;
      on.setAttribute("data-dragging", "");
      if (other) {
        const before = Math.hypot(last.x - other.x, last.y - other.y);
        zoom(Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, before), {
          x: (now.x + other.x) / 2,
          y: (now.y + other.y) / 2,
        });
      } else {
        const { scale, x, y } = view.current;
        show({ scale, x: x + now.x - last.x, y: y + now.y - last.y });
      }
    };
    const onUp = (event: PointerEvent) => {
      fingers.delete(event.pointerId);
      if (fingers.size === 0) on.removeAttribute("data-dragging");
    };
    // The end of a drag is not a click on what lies under it.
    const onClick = (event: MouseEvent) => {
      if (travelled < STILL || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };
    on.addEventListener("wheel", onWheel, { passive: false });
    on.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    on.addEventListener("click", onClick, { capture: true });
    return () => {
      on.removeEventListener("wheel", onWheel);
      on.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      on.removeEventListener("click", onClick, { capture: true });
    };
  }, [flow, show, zoom]);

  const { zoom: words } = S.map.world;
  return (
    <div className="wm-window">
      <div className="wm-stage" ref={stage} data-flow={flow ? "" : undefined}>
        <div className="wm-sheet" ref={sheet} style={flow ? undefined : { width: WIDTH }}>
          {children}
        </div>
      </div>
      {!flow && (
        <div className="wm-zoom" role="group" aria-label={words.label}>
          <button type="button" aria-label={words.in} title={words.in} onClick={() => zoom(STEP)}>
            <MapIcon name="plus" />
          </button>
          <button
            type="button"
            aria-label={words.out}
            title={words.out}
            disabled={!near}
            onClick={() => zoom(1 / STEP)}
          >
            <MapIcon name="minus" />
          </button>
        </div>
      )}
    </div>
  );
}
