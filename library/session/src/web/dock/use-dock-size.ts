/**
 * The size of a bottom dock, and whether a dock's box follows a change at once (`snap`) instead of
 * moving there.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { useCoarsePointer } from "@prismshadow/penguin-web/internal";
import {
  bottomDockHeight,
  bottomDockHeightCss,
  bottomDockMaxHeight,
  bottomDockMinHeight,
} from "./bottom-dock-size";
import { composerChangedByRoom, useComposerHeight } from "./composer-height";
import { bottomRatio } from "./dock-state";

/** The heights of the chat page around a bottom dock, as they change; 0 for one at the right. */
function useColumn(root: RefObject<HTMLElement | null>, horizontal: boolean) {
  const [column, setColumn] = useState({ host: 0, area: 0, find: 0 });
  /** The toolbar's height without a find bar. */
  const toolbarRest = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!horizontal) return;
    const host = root.current?.closest<HTMLElement>("[data-dock-host]");
    const area = root.current?.closest<HTMLElement>("[data-dock-bottom-area]");
    if (!host || !area) return;
    const measure = () => {
      // In parts of a pixel: rounded, a find bar's line would move the dock's edge by one.
      const whole = host.getBoundingClientRect().height;
      const below = area.getBoundingClientRect().height;
      const toolbar = whole - below;
      if (host.querySelector("[data-session-toolbar][data-find-open]") === null)
        toolbarRest.current = toolbar;
      const find = Math.max(0, toolbar - (toolbarRest.current ?? toolbar));
      const next = { host: whole, area: below, find };
      setColumn((last) =>
        next.host === last.host && next.area === last.area && next.find === last.find ? last : next,
      );
    };
    measure();
    // In the frame that measured: a plain update would lay the inside out one frame after the box.
    const observer = new ResizeObserver(() => flushSync(measure));
    observer.observe(host);
    observer.observe(area);
    return () => observer.disconnect();
  }, [root, horizontal]);
  return column;
}

export function useDockSize({
  root,
  horizontal,
  open,
  animateEntrance,
}: {
  root: RefObject<HTMLElement | null>;
  horizontal: boolean;
  open: boolean;
  animateEntrance: boolean;
}) {
  const column = useColumn(root, horizontal);
  const composer = useComposerHeight();
  const bottomSpace = { ...column, composer, touch: useCoarsePointer() };
  const bottomMax = bottomDockMaxHeight(bottomSpace);
  const bottomHeight = bottomDockHeight(bottomRatio(), bottomSpace);
  const bottomBox = bottomDockHeightCss(bottomRatio(), bottomSpace);

  // Suppress motion for an instant scope change or cross-dock move, including the first
  // host measurement when the destination mounts. Restore motion after the new size paints.
  const [snap, setSnap] = useState(!animateEntrance);
  const lastOpen = useRef(open);
  if (lastOpen.current !== open) {
    lastOpen.current = open;
    if (!animateEntrance) setSnap(true);
  }
  // Where the composer grew a line, the dock gives up that room at once: moving, its edge would
  // stand over the composer meanwhile. So it does where a window changes the composer. A dock
  // growing back, or resized on purpose, still moves; a find bar changes the text here and not the
  // height.
  const toolbar = column.host === 0 ? null : column.host - column.area;
  const [lastBottom, setLastBottom] = useState({
    toolbar,
    max: bottomMax,
    height: bottomHeight,
    box: bottomBox,
    composer,
  });
  if (
    horizontal &&
    (lastBottom.max !== bottomMax ||
      lastBottom.height !== bottomHeight ||
      lastBottom.box !== bottomBox)
  ) {
    setLastBottom({ toolbar, max: bottomMax, height: bottomHeight, box: bottomBox, composer });
    const toolbarMoved = lastBottom.toolbar !== null && toolbar !== lastBottom.toolbar;
    const composerGave = composer !== lastBottom.composer && composerChangedByRoom();
    const gaveWay = bottomMax < lastBottom.max && bottomHeight < lastBottom.height;
    if (bottomBox !== lastBottom.box && (toolbarMoved || composerGave || gaveWay)) setSnap(true);
  }
  useEffect(() => {
    if (!snap) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSnap(false));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [snap]);

  return {
    /** The chat page's height, which the stored ratio is a share of. */
    host: column.host,
    height: bottomHeight,
    box: bottomBox,
    bounds: [bottomDockMinHeight(bottomSpace), bottomMax] as [min: number, max: number],
    snap,
  };
}
