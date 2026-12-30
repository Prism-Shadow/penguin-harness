/**
 * A canvas: a sheet that opens whole and at its own size, and can be moved and enlarged by
 * dragging, with the buttons, with two fingers, or with the wheel while Ctrl or Cmd is held. The
 * wheel by itself scrolls the page. On a phone the sheet is a part of the page like any other.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import "./canvas.css";

const LARGEST = 2.5;
const STEP = 1.3;
/** A pointer that moves less than this has clicked. */
const STILL = 4;
/** What a card in view keeps from the canvas's edges. */
const MARGIN = 24;
/** As in canvas.css: narrower, the cards are stacked and nothing moves. */
const NARROW = 860;

interface View {
  scale: number;
  x: number;
  y: number;
}
const WHOLE: View = { scale: 1, x: 0, y: 0 };

export function Canvas({
  label,
  focus,
  children,
}: {
  label: string;
  /** The `data-card` to keep in view, beside the drawer that is open for it. */
  focus: string | null;
  children: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const view = useRef(WHOLE);
  /** Whether a person has moved the sheet: then closing the drawer leaves it there. */
  const moved = useRef(false);
  const [whole, setWhole] = useState(true);

  const show = useCallback((next: View, glide = false) => {
    const scale = Math.min(LARGEST, Math.max(1, next.scale));
    view.current = { ...next, scale };
    const at = sheet.current!.style;
    at.transition = glide ? "transform 220ms cubic-bezier(0.2, 0, 0, 1)" : "none";
    at.transform = `translate(${next.x}px, ${next.y}px) scale(${scale})`;
    // The grid moves with the sheet.
    const ground = stage.current!.style;
    ground.setProperty("--x", `${next.x}px`);
    ground.setProperty("--y", `${next.y}px`);
    ground.setProperty("--scale", `${scale}`);
    setWhole(scale === 1 && Math.abs(next.x) < 1 && Math.abs(next.y) < 1);
  }, []);

  /** Nothing gets lost: along each side the sheet covers the canvas. */
  const kept = useCallback(({ scale, x, y }: View): View => {
    const { clientWidth, clientHeight } = stage.current!;
    const { offsetWidth, offsetHeight } = sheet.current!;
    const hold = (at: number, room: number, size: number) =>
      Math.min(0, Math.max(Math.min(0, room - size), at));
    return {
      scale,
      x: hold(x, clientWidth, offsetWidth * scale),
      y: hold(y, clientHeight, offsetHeight * scale),
    };
  }, []);

  const zoom = useCallback(
    (by: number, at?: { x: number; y: number }) => {
      const { scale, x, y } = view.current;
      const next = Math.min(LARGEST, Math.max(1, scale * by));
      const { clientWidth, clientHeight } = stage.current!;
      const point = at ?? { x: clientWidth / 2, y: clientHeight / 2 };
      moved.current = next > 1;
      show(
        kept({
          scale: next,
          x: point.x - ((point.x - x) * next) / scale,
          y: point.y - ((point.y - y) * next) / scale,
        }),
        at === undefined,
      );
    },
    [kept, show],
  );

  /** Moves a card into the part of the canvas that nothing covers. */
  const bringIn = useCallback(
    (card: HTMLElement) => {
      const window = stage.current!.getBoundingClientRect();
      const box = card.getBoundingClientRect();
      const drawer = document.querySelector<HTMLElement>(".map-panel")?.offsetWidth ?? 0;
      const right = Math.min(window.right, innerWidth - drawer) - MARGIN;
      const into = (start: number, end: number, from: number, to: number) =>
        end > to ? to - end : start < from ? from - start : 0;
      const { scale, x, y } = view.current;
      show(
        {
          scale,
          x: x + into(box.left, box.right, window.left + MARGIN, right),
          y: y + into(box.top, box.bottom, window.top + MARGIN, window.bottom - MARGIN),
        },
        true,
      );
    },
    [show],
  );

  useLayoutEffect(() => {
    if (stage.current!.clientWidth < NARROW) return;
    const card =
      focus && stage.current!.querySelector<HTMLElement>(`[data-card="${CSS.escape(focus)}"]`);
    if (card) bringIn(card);
    else show(moved.current ? kept(view.current) : WHOLE, true);
  }, [focus, bringIn, kept, show]);

  useEffect(() => {
    const on = stage.current!;
    const narrow = () => on.clientWidth < NARROW;
    const at = (event: { clientX: number; clientY: number }) => {
      const { left, top } = on.getBoundingClientRect();
      return { x: event.clientX - left, y: event.clientY - top };
    };
    const onWheel = (event: WheelEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || narrow()) return;
      event.preventDefault();
      zoom(Math.exp(-event.deltaY / 300), at(event));
    };
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || narrow()) return;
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
        return;
      }
      const { scale, x, y } = view.current;
      // A whole sheet gives a little and comes back, so a hand feels that it can be moved.
      const give = scale === 1 ? 0.35 : 1;
      moved.current = scale > 1;
      show({ scale, x: x + (now.x - last.x) * give, y: y + (now.y - last.y) * give });
    };
    const onUp = (event: PointerEvent) => {
      if (!fingers.delete(event.pointerId) || fingers.size > 0) return;
      if (on.hasAttribute("data-dragging")) show(kept(view.current), true);
      on.removeAttribute("data-dragging");
    };
    // The end of a drag is not a click on what lies under it.
    const onClick = (event: MouseEvent) => {
      if (travelled < STILL || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    };
    // The browser would scroll the sheet out of its frame to show what the keyboard reaches.
    const onFocus = (event: FocusEvent) => {
      on.scrollTo(0, 0);
      const target = event.target as HTMLElement;
      if (!narrow() && target.matches(":focus-visible")) bringIn(target);
    };
    const onResize = () => {
      if (narrow()) moved.current = false;
      show(moved.current ? kept(view.current) : WHOLE);
    };
    on.addEventListener("wheel", onWheel, { passive: false });
    on.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    on.addEventListener("click", onClick, { capture: true });
    on.addEventListener("focusin", onFocus);
    window.addEventListener("resize", onResize);
    return () => {
      on.removeEventListener("wheel", onWheel);
      on.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      on.removeEventListener("click", onClick, { capture: true });
      on.removeEventListener("focusin", onFocus);
      window.removeEventListener("resize", onResize);
    };
  }, [bringIn, kept, show, zoom]);

  const words = S.map.canvas;
  const buttons = [
    { name: words.in, icon: "plus", act: () => zoom(STEP) },
    { name: words.out, icon: "minus", act: () => zoom(1 / STEP) },
    {
      name: words.fit,
      icon: "cornersOut",
      act: () => {
        moved.current = false;
        show(WHOLE, true);
      },
    },
  ] as const;
  return (
    <div className="cv" data-whole={whole ? "" : undefined}>
      <div className="cv-stage" ref={stage}>
        <div className="cv-sheet" ref={sheet}>
          {children}
        </div>
      </div>
      <div className="cv-tools" role="group" aria-label={label}>
        {buttons.map(({ name, icon, act }) => (
          <button
            key={name}
            type="button"
            aria-label={name}
            title={name}
            disabled={whole && icon !== "plus"}
            onClick={act}
          >
            <MapIcon name={icon} />
          </button>
        ))}
      </div>
    </div>
  );
}
