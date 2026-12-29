/**
 * The way through a long conversation, one entry an exchange (outline-model.ts), in one of two
 * shapes. `ConversationOutline` is a rail of ticks in the left margin, a window around the reading
 * position; the pointer passes through it but for the ticks. `OutlineMenuButton` is a menu in the
 * header, for where the rail has no room or there is no hover. The page picks one
 * (`useOutlineRailFit`); a short conversation has neither.
 * Only an anchor that is an entry counts for the reading position: banners and later rounds of a
 * goal have anchors too.
 */
import {
  memo,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import { TableOfContentsIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  StatusDot,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { S, sayReaderJump, LiveSize, useLiveSize } from "@prismshadow/penguin-web/internal";
import {
  type OutlineEntry,
  globalTurnNumber,
  outlineVisible,
  previewText,
  railTickPitch,
  railWindowHalf,
  windowOutline,
} from "./outline-model";
import { tokenMs } from "../lib/motion-token";

/** Distance of the scrollspy "reading line" below the scrollport top: the entry whose anchor last crossed it counts as active. */
const READING_LINE_PX = 96;

/** How long the hover card waits before opening: short, since the rail is scrubbed. */
const CARD_DELAY_MS = 150;

/** The free margin the rail needs: with less the ticks would stand on the text. */
const GUTTER_MIN_PX = 56;

/** The stream column cap the gutter derives from (Tailwind max-w-3xl = 48rem). */
const COLUMN_MAX_REM = 48;

/** The rail's hover-preview interaction needs a pointer that can hover. */
const HOVER_QUERY = "(hover: hover) and (pointer: fine)";

/**
 * Measured outside React: only the two shapes render when the rail comes or goes, and not the page.
 */
export interface OutlineRailFit {
  /** The free margin left of the column. */
  gutter: LiveSize;
  /** The stream container's height: the rail takes its tick count and pitch from it. */
  height: LiveSize;
}

let hoverMatchMedia: typeof window.matchMedia | null = null;
let hoverMql: MediaQueryList | null = null;
const hoverListeners = new Set<() => void>();
function onHoverQueryChange() {
  for (const fn of hoverListeners) fn();
}
function getHoverMql(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  if (hoverMatchMedia !== window.matchMedia) {
    hoverMql?.removeEventListener("change", onHoverQueryChange);
    hoverMatchMedia = window.matchMedia;
    hoverMql = window.matchMedia(HOVER_QUERY);
    if (hoverListeners.size > 0) hoverMql.addEventListener("change", onHoverQueryChange);
  }
  return hoverMql;
}
function subscribeHoverQuery(onChange: () => void): () => void {
  const mq = getHoverMql();
  if (!mq) return () => {};
  if (hoverListeners.size === 0) mq.addEventListener("change", onHoverQueryChange);
  hoverListeners.add(onChange);
  return () => {
    hoverListeners.delete(onChange);
    if (hoverListeners.size === 0) hoverMql?.removeEventListener("change", onHoverQueryChange);
  };
}
function matchesHoverQuery(): boolean {
  return getHoverMql()?.matches ?? false;
}

const outlineFitCallbacks = new Map<HTMLElement, (entry?: ResizeObserverEntry) => void>();
let sharedOutlineRO: ResizeObserver | null = null;
let sharedOutlineROImpl: typeof ResizeObserver | null = null;
let cachedRootRem: number | null = null;
let remObserverStarted = false;

function getRootRem(): number {
  if (cachedRootRem !== null) return cachedRootRem;
  if (typeof document === "undefined") return 16;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  if (!remObserverStarted && typeof MutationObserver !== "undefined") {
    remObserverStarted = true;
    new MutationObserver(() => {
      cachedRootRem = null;
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["style", "class", "data-theme"],
    });
  }
  cachedRootRem = rem;
  return rem;
}

function getSharedOutlineRO(): ResizeObserver | null {
  if (typeof ResizeObserver === "undefined") return null;
  if (sharedOutlineROImpl !== ResizeObserver) {
    sharedOutlineRO?.disconnect();
    sharedOutlineROImpl = ResizeObserver;
    sharedOutlineRO = new ResizeObserver((entries) => {
      if (!entries) {
        for (const fn of outlineFitCallbacks.values()) fn();
        return;
      }
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const el = entry?.target;
        if (el instanceof HTMLElement) outlineFitCallbacks.get(el)?.(entry);
      }
    });
  }
  return sharedOutlineRO;
}

const wideEnough = (gutter: number | null) => gutter !== null && gutter >= GUTTER_MIN_PX;

/** Whether the rail can show: hover-capable pointer AND a wide-enough measured gutter. */
function useRailShown(fit: OutlineRailFit): boolean {
  const pointerFine = useSyncExternalStore(subscribeHoverQuery, matchesHoverQuery, () => false);
  return useLiveSize(fit.gutter, wideEnough) && pointerFine;
}

/** What the last page measured, for the next one to start from. */
let lastGutter: number | null = null;

/**
 * Whether the rail fits, measured live. On `version` and `loading` too: the scroller comes anew
 * with another conversation and with its history.
 */
export function useOutlineRailFit(
  scrollRef: RefObject<HTMLDivElement | null>,
  version: number,
  loading: boolean,
): OutlineRailFit {
  const [fit] = useState(() => ({ gutter: new LiveSize(lastGutter), height: new LiveSize() }));

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = (entry?: ResizeObserverEntry) => {
      const tall = entry?.contentRect ? entry.contentRect.height : el.clientHeight;
      const rem = getRootRem();
      // The stream's padding and half the room beside the column. The padding on the right may be
      // another.
      const style = getComputedStyle(el);
      // While the sidebar unfolds, the stream's box reaches back under it (window-chrome.css) and is
      // padded by as much: that is no room of the column's.
      const inset = el.hasAttribute("data-fold-reach")
        ? style.getPropertyValue("--fold-inset")
        : style.paddingLeft;
      const padLeft = parseFloat(inset) || 0;
      const inner = entry?.contentRect
        ? entry.contentRect.width
        : el.clientWidth - padLeft - (parseFloat(style.paddingRight) || 0);
      if (inner <= 0 && tall === 0) return;
      fit.height.set(tall);
      const gutter = padLeft + Math.max(0, inner - COLUMN_MAX_REM * rem) / 2;
      lastGutter = gutter;
      // Drawn in the frame it is measured in: the rail and the toolbar's button change places by it.
      if (entry && wideEnough(gutter) !== wideEnough(fit.gutter.value))
        flushSync(() => fit.gutter.set(gutter));
      else fit.gutter.set(gutter);
    };
    const hasNativeRO =
      typeof ResizeObserver !== "undefined" && String(ResizeObserver).includes("[native code]");
    if (!hasNativeRO) {
      measure();
      if (typeof ResizeObserver === "undefined") return;
      const ro = new ResizeObserver((entries) => measure(entries?.[0]));
      ro.observe(el);
      return () => ro.disconnect();
    }
    const ro = getSharedOutlineRO();
    if (!ro) return;
    outlineFitCallbacks.set(el, measure);
    ro.observe(el);
    return () => {
      ro.unobserve(el);
      outlineFitCallbacks.delete(el);
    };
    // The element is read from the ref per run; `version` and `loading` are the remount signals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRef, version, loading, fit]);

  return fit;
}

/**
 * The last entry above the reading line; at the bottom the newest, as a short last turn never
 * crosses the line.
 */
function computeActiveAnchor(container: HTMLElement, entryIds: ReadonlySet<number>): number | null {
  const anchors = container.querySelectorAll<HTMLElement>("[data-outline-anchor]");
  if (anchors.length === 0) return null;
  let last: number | null = null;
  let active: number | null = null;
  const line = container.scrollTop + READING_LINE_PX;
  for (const anchor of anchors) {
    const id = Number(anchor.dataset["outlineAnchor"]);
    if (!entryIds.has(id)) continue;
    last = id;
    if (anchor.offsetTop <= line) active = id;
  }
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 2;
  return atBottom ? last : active;
}

/** The landing wash in flight: one at a time (an animation on a detached node is harmless). */
let flash: Animation | null = null;

/**
 * The message that was jumped to lights up once. No class: React owns the element's, and a render
 * would strip it.
 */
function washLanded(anchor: HTMLElement): void {
  if (typeof anchor.animate !== "function") return;
  flash?.cancel();
  // The kit's accent, from a part drawn with it: the message itself isn't one yet.
  const kit = document.querySelector(".style-penguin") ?? anchor;
  const accent = getComputedStyle(kit).getPropertyValue("--accent").trim();
  const beat = tokenMs("--duration-spring-effects-slow");
  if (accent === "" || beat === 0) return;
  flash = anchor.animate(
    [
      { backgroundColor: accent, borderRadius: "var(--radius-lg)" },
      { backgroundColor: accent, borderRadius: "var(--radius-lg)", offset: 0.5 },
      { backgroundColor: "transparent", borderRadius: "var(--radius-lg)" },
    ],
    { duration: beat * 2, easing: "ease-out" },
  );
}

/** Scrolls the stream to an entry's anchor and washes the landed-on message. */
function jumpToAnchor(container: HTMLElement | null, id: number): void {
  if (!container) return;
  sayReaderJump(container);
  const anchor = container.querySelector<HTMLElement>(`[data-outline-anchor="${id}"]`);
  if (!anchor) {
    container.dispatchEvent(new CustomEvent("penguin:outline-jump", { detail: { id } }));
    return;
  }
  // Instant jump (the glide is for returning to the live bottom, not for navigation);
  // the resulting scroll event lets stream-follow exit/resume by its own rules.
  container.scrollTo({ top: Math.max(0, anchor.offsetTop - 8) });
  washLanded(anchor);
}

/** Turns are hidden past the window. */
function RailOverflowMark({ edge }: { edge: "above" | "below" }) {
  return (
    <div
      data-outline-overflow={edge}
      aria-hidden
      className={`flex w-10 flex-col items-start gap-1 pl-4 ${edge === "above" ? "pb-1.5" : "pt-1.5"}`}
    >
      {[0, 1, 2].map((i) => (
        // ui-allow hand-box: a mark of the rail, a figure of the conversation as its ticks are
        <span key={i} className="size-0.5 rounded-full bg-border" />
      ))}
    </div>
  );
}

/** The turn's reply preview for a card/menu row: text, an "answering" pulse for the newest running turn, or "". */
function answerPreview(
  entry: OutlineEntry,
  entries: readonly OutlineEntry[],
  running: boolean,
  max: number,
): string {
  if (entry.answer) return previewText(entry.answer, max);
  return running && entry === entries[entries.length - 1] ? S.chat.outlineAnswering : "";
}

function OutlineTick({
  entry,
  entries,
  running,
  active,
  tickLabel,
  pitch,
  onTickClick,
}: {
  entry: OutlineEntry;
  entries: readonly OutlineEntry[];
  running: boolean;
  active: boolean;
  tickLabel: string;
  pitch: number;
  onTickClick: () => void;
}) {
  // Always keep HoverCard + HoverCardTrigger mounted so focusing/hovering a tick never swaps
  // the underlying <button> DOM node or drops keyboard focus; lazy-mount only the card content.
  const [contentMounted, setContentMounted] = useState(false);
  const answer = contentMounted ? answerPreview(entry, entries, running, 160) : "";
  return (
    <HoverCard
      onOpenChange={(open) => {
        if (open) setContentMounted(true);
      }}
      onOpenChangeComplete={(open) => {
        if (!open) setContentMounted(false);
      }}
    >
      <HoverCardTrigger
        delay={CARD_DELAY_MS}
        closeDelay={0}
        onClick={onTickClick}
        render={
          // ui-allow raw-control: as high as the pitch that the number of turns gives, down to a few pixels; every kit control has a least height
          <button
            type="button"
            data-outline-tick={entry.anchorId}
            aria-current={active || undefined}
            aria-label={tickLabel}
            style={{ height: pitch }}
            className="group/tick pointer-events-auto flex w-10 items-center pl-2.5"
          />
        }
      >
        {/* The mark is smaller than the button, which is as tall as the pitch. Its length
            snaps: a width in motion is layout. */}
        {/* ui-allow hand-box: the tick of a figure, on the pitch that the number of turns gives it */}
        <span
          className={`h-0.5 rounded-full transition-colors ${
            active ? "w-5 bg-foreground" : "w-3.5 bg-border group-hover/tick:bg-muted-foreground"
          }`}
        />
      </HoverCardTrigger>
      {contentMounted && (
        <HoverCardContent
          side="right"
          align="center"
          data-outline-card
          aria-hidden
          className="w-80"
        >
          <p
            className={`truncate text-sm ${
              entry.question === "" ? "italic text-muted-foreground" : "font-medium"
            }`}
          >
            {entry.question || S.chat.outlineNoText}
          </p>
          {answer !== "" && (
            <p className="mt-1 line-clamp-3 text-sm leading-snug text-muted-foreground">
              {/* An empty answer here is the reply still being written: the live dot
                  says so. */}
              {entry.answer === "" && (
                <StatusDot status="running" className="mr-1.5 align-middle" />
              )}
              {answer}
            </p>
          )}
        </HoverCardContent>
      )}
    </HoverCard>
  );
}

export const ConversationOutline = memo(function ConversationOutline({
  entries,
  turnOffset = 0,
  version,
  scrollRef,
  running,
  fit,
}: {
  entries: OutlineEntry[];
  /**
   * Turns before the loaded part: the ticks' numbers count them, and the dots at the top say that
   * there are more.
   */
  turnOffset?: number;
  /** Stream repaint signal: re-runs the scrollspy as content grows or the stream remounts. */
  version: number;
  /** MessageStream's scroll container (null while the stream isn't mounted, e.g. the empty greeting). */
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Whether a Task is running: the newest entry's card then previews "answering" while its reply text hasn't started. */
  running: boolean;
  /** The page-owned rail-fit measurement (shared with the toolbar fallback's visibility). */
  fit: OutlineRailFit;
}) {
  const [activeId, setActiveId] = useState<number | null>(null);
  const shown = useRailShown(fit);

  // On scroll and as the content grows, which moves the anchors without a scroll. In a frame, so
  // that no commit has to lay the page out.
  useEffect(() => {
    const el = scrollRef.current;
    if (!shown || !el || !outlineVisible(turnOffset, entries.length)) return;
    const ids = new Set(entries.map((entry) => entry.anchorId));
    let raf: number | null = null;
    const compute = () => {
      raf = null;
      const container = scrollRef.current;
      if (container) setActiveId(computeActiveAnchor(container, ids));
    };
    const onScroll = () => {
      raf ??= requestAnimationFrame(compute);
    };
    raf = requestAnimationFrame(compute);
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (raf !== null) cancelAnimationFrame(raf);
    };
    // `entries` is rebuilt per version; length + version cover it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, scrollRef, entries.length, turnOffset, version]);

  // As many ticks as the rail has height for. `start` is the first one's number in the whole
  // conversation.
  const half = useLiveSize(fit.height, (height) => railWindowHalf(height ?? 0));
  const { start, end } = windowOutline(
    entries.length,
    entries.findIndex((en) => en.anchorId === activeId),
    half,
    half,
  );
  const visible = entries.slice(start, end);

  // Pitch compresses toward MIN as the window outgrows the rail; railWindowHalf already
  // sized the window so the stack (plus edge dots) fits the height at minimum pitch.
  const pitch = useLiveSize(fit.height, (height) => railTickPitch(height ?? 0, visible.length));

  // The gate counts the WHOLE conversation (loaded + unloaded turns): a long session
  // whose tail window happens to hold few entries still deserves its index.
  if (!shown || !outlineVisible(turnOffset, entries.length)) return null;

  return (
    // The pointer passes through it to the stream.
    <nav
      aria-label={S.chat.outlineTitle}
      data-outline-rail
      className="style-penguin pointer-events-none absolute inset-y-0 left-0 z-raised flex flex-col items-start justify-center"
    >
      {/* If the height was mismeasured, no tick lies over the header or the message box. */}
      <div className="max-h-full overflow-hidden">
        {/* "More above" also covers turns not yet LOADED (turnOffset > 0): the dots tell
            the same story either way — earlier turns exist beyond the rendered ticks. */}
        {(start > 0 || turnOffset > 0) && <RailOverflowMark edge="above" />}
        {visible.map((entry, i) => (
          <OutlineTick
            key={entry.anchorId}
            entry={entry}
            entries={entries}
            running={running}
            active={entry.anchorId === activeId}
            tickLabel={S.chat.outlineTickLabel(
              globalTurnNumber(turnOffset, start + i),
              entry.question || S.chat.outlineNoText,
            )}
            pitch={pitch}
            onTickClick={() => {
              jumpToAnchor(scrollRef.current, entry.anchorId);
              setActiveId(entry.anchorId);
            }}
          />
        ))}
        {end < entries.length && <RailOverflowMark edge="below" />}
      </div>
    </nav>
  );
});

/**
 * The menu in the header, there when the rail can't be. Where the reader is, is worked out as it
 * opens.
 */
export function OutlineMenuButton({
  fit,
  ...menu
}: Parameters<typeof OutlineMenu>[0] & { fit: OutlineRailFit }) {
  return useRailShown(fit) ? null : (
    <span className="style-penguin contents">
      <OutlineMenu {...menu} />
    </span>
  );
}

function OutlineMenu({
  entries,
  turnOffset = 0,
  scrollRef,
  running,
}: {
  entries: OutlineEntry[];
  /** Turns before the loaded part: they count for whether there is a menu, which lists the loaded ones. */
  turnOffset?: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState<number | null>(null);
  // Same gate as the rail: with this few turns neither shape earns its place.
  if (!outlineVisible(turnOffset, entries.length)) return null;

  const setOpenComputing = (next: boolean) => {
    if (next && scrollRef.current) {
      setActiveId(
        computeActiveAnchor(scrollRef.current, new Set(entries.map((entry) => entry.anchorId))),
      );
    }
    setOpen(next);
  };

  return (
    <DropdownMenu open={open} onOpenChange={setOpenComputing}>
      <Tooltip>
        <TooltipTrigger
          render={
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={S.chat.outlineTitle}
                  className="shrink-0 text-muted-foreground"
                />
              }
            />
          }
        >
          <TableOfContentsIcon aria-hidden />
        </TooltipTrigger>
        <TooltipContent hidden={open}>{S.chat.outlineTitle}</TooltipContent>
      </Tooltip>
      {/* Portaled: it drops over the docks, and nothing in the Chat window may cover it. */}
      <DropdownMenuContent align="end" className="w-72">
        {/* The turn on the screen wears the check mark. */}
        <DropdownMenuRadioGroup value={activeId}>
          {entries.map((entry) => {
            const answer = answerPreview(entry, entries, running, 80);
            return (
              <DropdownMenuRadioItem
                key={entry.anchorId}
                value={entry.anchorId}
                data-outline-menu-entry={entry.anchorId}
                closeOnClick
                onClick={() => jumpToAnchor(scrollRef.current, entry.anchorId)}
                className="block min-w-0"
              >
                <span
                  className={`block truncate text-sm ${
                    entry.question === "" ? "italic text-muted-foreground" : "font-medium"
                  }`}
                >
                  {entry.question || S.chat.outlineNoText}
                </span>
                {answer !== "" && (
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {entry.answer === "" && (
                      <StatusDot status="running" className="mr-1.5 align-middle" />
                    )}
                    {answer}
                  </span>
                )}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
