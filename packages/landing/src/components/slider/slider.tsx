/**
 * A row of cards that runs off the right edge, for whatever does not fit side by side. It is the
 * browser's own sideways scrolling, so touch, a trackpad and the keyboard work without us; cards
 * come to rest on the page's left edge, and the next one shows cut off. The two arrows go one card
 * at a time, and pale at their end. A row that fits shows no arrows.
 *
 * `<Slider label="…">` takes one card per child; `--slider-card` on it sets their width.
 */
import { Children, useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { S } from "../../lib/strings";
import { ArrowRightIcon } from "../icons";
import { nextStop } from "./stops";
import "./slider.css";

type Direction = -1 | 1;
interface Reach {
  back: boolean;
  on: boolean;
}

export function Slider({
  label,
  children,
  className = "",
  style,
}: {
  /** What the row holds, for a screen reader. */
  label: string;
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
}) {
  const row = useRef<HTMLUListElement>(null);
  const id = useId();
  const still = usePrefersReducedMotion();
  const [reach, setReach] = useState<Reach>({ back: false, on: false });

  const measure = useCallback(() => {
    const el = row.current;
    if (!el) return;
    const rest = el.scrollWidth - el.clientWidth;
    const next = { back: el.scrollLeft > 2, on: el.scrollLeft < rest - 2 };
    setReach((now) => (now.back === next.back && now.on === next.on ? now : next));
  }, []);
  useEffect(() => {
    const el = row.current;
    if (!el) return;
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const sizes = new ResizeObserver(measure);
    sizes.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      sizes.disconnect();
    };
  }, [measure]);

  const go = (direction: Direction) => {
    const el = row.current;
    if (!el) return;
    const edge = parseFloat(getComputedStyle(el).paddingLeft) || 0;
    const stops = [...el.children].map((card) => (card as HTMLElement).offsetLeft - edge);
    el.scrollTo({
      left: nextStop(stops, el.scrollLeft, direction),
      behavior: still ? "instant" : "smooth",
    });
  };
  // Only on the row itself: what is inside a card keeps its own keys.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    go(event.key === "ArrowRight" ? 1 : -1);
  };

  const arrow = (direction: Direction, name: string, open: boolean) => (
    <button
      type="button"
      aria-label={name}
      aria-controls={id}
      // Not `disabled`, which would drop the focus of whoever has just arrived at the end.
      aria-disabled={!open}
      className="slider-arrow"
      data-direction={direction}
      onClick={() => open && go(direction)}
    >
      <ArrowRightIcon className="h-4 w-4" />
    </button>
  );
  return (
    <div className={`slider ${className}`} style={style}>
      <ul
        ref={row}
        id={id}
        role="list"
        aria-label={label}
        tabIndex={reach.back || reach.on ? 0 : undefined}
        className="slider-row"
        onKeyDown={onKeyDown}
      >
        {Children.map(children, (child) => (
          <li className="slider-card">{child}</li>
        ))}
      </ul>
      {(reach.back || reach.on) && (
        <div className="slider-arrows">
          {arrow(-1, S.slider.back, reach.back)}
          {arrow(1, S.slider.on, reach.on)}
        </div>
      )}
    </div>
  );
}
