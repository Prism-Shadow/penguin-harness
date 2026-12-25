import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";

export interface TabScrollLabels {
  previous: string;
  next: string;
}

/** Keep native touch scrolling. The buttons sit outside the tablist and never select a tab. */
export function TabScroll({
  active,
  labels,
  children,
}: {
  active: string;
  labels: TabScrollLabels;
  children: ReactNode;
}) {
  const rail = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const [edges, setEdges] = useState({ left: 0, right: 0 });

  // The controls stay out of the layout, so adding one cannot make the other necessary.
  const bounds = () => {
    const strip = rail.current!;
    const width = back.current!.offsetWidth;
    const start = strip.scrollLeft;
    const end = start + strip.clientWidth;
    return {
      left: start > 1 ? start + width : 0,
      right: end < strip.scrollWidth - 1 ? end - width : strip.scrollWidth,
    };
  };
  const tabs = () => Array.from(rail.current!.querySelectorAll<HTMLElement>('[role="tab"]'));
  const endOf = (tab: HTMLElement) => tab.offsetLeft + tab.offsetWidth;

  // Leave the fragments of cut-off labels behind the clip. During a swipe between two
  // wide tabs there may be no whole one yet. Keep the space between the controls visible.
  const measure = () => {
    const strip = rail.current!;
    const { left, right } = bounds();
    const whole = tabs().filter((tab) => tab.offsetLeft >= left - 1 && endOf(tab) <= right + 1);
    const first = whole[0];
    const last = whole.at(-1);
    setEdges({
      left: left > 0 ? (first?.offsetLeft ?? left) - strip.scrollLeft : 0,
      right:
        right < strip.scrollWidth
          ? strip.scrollLeft + strip.clientWidth - (last ? endOf(last) : right)
          : 0,
    });
  };

  const reveal = (tab: HTMLElement) => {
    const strip = rail.current!;
    const { left, right } = bounds();
    if (tab.offsetLeft < left || endOf(tab) > right) {
      strip.scrollLeft = tab.offsetLeft + (tab.offsetWidth - strip.clientWidth) / 2;
    }
  };

  useLayoutEffect(() => {
    const strip = rail.current!;
    const resize = () => {
      const selected = strip.querySelector<HTMLElement>('[aria-selected="true"]');
      if (selected) reveal(selected);
      measure();
    };
    resize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(resize);
    observer.observe(strip);
    observer.observe(strip.firstElementChild!);
    return () => observer.disconnect();
  }, [active]);

  const step = (forward: boolean) => {
    const strip = rail.current!;
    const { left, right } = bounds();
    const target = forward
      ? tabs().find((tab) => endOf(tab) > right + 1)
      : tabs()
          .reverse()
          .find((tab) => tab.offsetLeft < left - 1);
    if (!target) return;
    const width = back.current!.offsetWidth;
    strip.scrollLeft = forward
      ? target.offsetLeft - width
      : endOf(target) + width - strip.clientWidth;
    // At an end the pressed button disappears. Leave keyboard focus in the revealed tabs.
    if (forward ? bounds().right === strip.scrollWidth : bounds().left === 0) {
      target.focus({ preventScroll: true });
    }
  };

  const control =
    "absolute inset-y-0 flex w-7 items-center justify-center text-fg-muted transition-colors duration-150 hover:text-fg";
  return (
    // Keep keyboard outlines inside the clipped strip, including its outermost buttons.
    <div className="relative max-w-full border-b border-line [&_button:focus-visible]:[outline-offset:-4px]">
      <button
        type="button"
        ref={back}
        aria-label={labels.previous}
        data-tooltip={labels.previous}
        className={`${control} left-0 ${edges.left ? "" : "invisible"}`}
        onClick={() => step(false)}
      >
        <GlyphIcon d={ICONS.chevronLeft} size={ICON_SIZE.iconButton} />
      </button>
      <div
        ref={rail}
        className="@container relative overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ clipPath: `inset(0 ${edges.right}px 0 ${edges.left}px)` }}
        onScroll={measure}
        onFocus={(event) => reveal(event.target)}
        onKeyDown={(event) => {
          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
          const items = tabs();
          const index = items.indexOf(event.target as HTMLElement);
          if (index < 0) return;
          event.preventDefault();
          const next =
            items[(index + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length]!;
          next.focus({ preventScroll: true });
          next.click();
        }}
      >
        {children}
      </div>
      <button
        type="button"
        aria-label={labels.next}
        data-tooltip={labels.next}
        className={`${control} right-0 ${edges.right ? "" : "invisible"}`}
        onClick={() => step(true)}
      >
        <GlyphIcon d={ICONS.chevronRight} size={ICON_SIZE.iconButton} />
      </button>
    </div>
  );
}
