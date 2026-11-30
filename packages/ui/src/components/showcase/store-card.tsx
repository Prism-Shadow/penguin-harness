/**
 * A store card: one thing in a catalogue the way an app store lists it, with its one action
 * button (`InstallButton`) in a fixed place. The Web App's plugin market lists its plugins with it.
 *
 * Two layouts:
 *
 * - `card`, in a grid: the thing's cover across the card's top (`Cover`, 16:9 at the card's
 *   width), the version in a chip on the cover's top end corner, then the name and one line of
 *   description, and a foot — a short muted line of facts at its start, the action at its end.
 *   While an install of the thing runs, the cover is dimmed under the turning install ring (a
 *   phone's home screen showing an app arriving); an install that stopped dims it under the
 *   attention mark, and the line under the name says why (`alert`). Both are drawn over the
 *   cover, so nothing around it moves.
 * - `row`, in a list: one ruled line with no frame — the icon, the name over a one-line
 *   description, the facts and the action at the row's end, dropping under the text in a narrow
 *   column. No cover: a list is for reading names.
 *
 * The cover, the name and the description are one opener — a link when the host gives an `href`
 * (the thing's page has an address), a button otherwise. A press anywhere else on the card that is
 * not one of its controls opens it too, as every catalogue card does; the action sits outside the
 * opener, since a control wrapped around another hides it from assistive technology, and a press
 * on it never opens the card. The text gives way and the action never does: the name and the
 * description each keep to one line (whole on hover).
 *
 * `StoreGrid` lays the cards out by the width of the column it stands in: four columns at most,
 * fewer as the column narrows (each at least 12 rem), and never fewer than two, so a phone's
 * column shows two narrow cards side by side; the gutter between columns is wider than the one
 * between rows. Its list
 * layout stands the rows two abreast wherever two of at least 22 rem fit, one otherwise (or
 * always one, `one`): a row's floor is the larger of 22 rem and half the width less half the
 * gutter (and a pixel, so rounding never drops the second column).
 *
 * Props only: every word, the cover, the icon and the action are the caller's.
 */
import { useRef } from "react";
import type { HTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { ICON_SIZE } from "../../icon-scale";
import { useMeasuredWidth } from "../layout/measure/use-measured-width";
import { InstallRing } from "../icons/spinner/spinner";
import { GlyphIcon } from "../icons/glyph-icon/glyph-icon";
import { ICONS } from "../icons/icons";
import { Card } from "../layout/card/card";

export type StoreCardLayout = "card" | "row";

/** Where an install of the thing stands, as the cover shows it: under way, or stopped. */
export type StoreCardInstall = "running" | "failed";

export interface StoreCardProps extends Omit<HTMLAttributes<HTMLElement>, "title" | "onClick"> {
  layout?: StoreCardLayout;
  /** The card layout's lead: the thing's cover at its thumbnail rendition (`Cover`). */
  cover?: ReactNode;
  /** The row layout's lead: the thing's icon, drawn at `STORE_ROW_ICON_PX` by the caller. */
  icon?: ReactNode;
  /** The version as the caller writes it (`v1.2.0`): a chip on the cover's top end corner. */
  version?: string;
  /** An install of the thing under way, or stopped, drawn over the cover (card layout). */
  install?: StoreCardInstall | null;
  /**
   * How far the install under way is, 0 to 1, when its amount is known (a download): the ring
   * fills that far, as a phone store's ring does, the button saying the percent; unknown, the
   * ring turns.
   */
  installValue?: number | null;
  title: string;
  /** The id behind a display name, on the title's hover. */
  titleHint?: string;
  description: string;
  /**
   * What stands in for the description while it matters more — why an install stopped — in the
   * attention ink, on the same one line.
   */
  alert?: string;
  /** A short line of facts at the foot's start (where it came from, who uses it); one line. */
  meta?: ReactNode;
  /** The card's one action (`InstallButton`), at the foot's end. */
  action?: ReactNode;
  /** The thing's page, when it has an address: the opener is then a link. */
  href?: string;
  /** Opens the thing: the opener's press, or the link's click (the host may route it). */
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
  /** What the card owns besides: its dialogs. */
  children?: ReactNode;
}

/** The row's icon edge in px: large enough to read a glyph, small enough to lead a line. */
export const STORE_ROW_ICON_PX = 36;

/** The install ring over a cover, in px, until the cover has been measured. */
const COVER_RING_PX = 76;

/**
 * A press on the card's own surface: inside its box (not in a dialog it owns, which React hands
 * up through the portal) and on none of its controls (the opener acts itself).
 */
function bodyPress(event: MouseEvent<HTMLElement>): boolean {
  const target = event.target as Element | null;
  if (target === null || !event.currentTarget.contains(target)) return false;
  return target.closest("a, button, input, select, textarea, label, summary") === null;
}

/**
 * The generated cover's icon tile is this share of the cover's width (showcase.css
 * `.showcase-art-tile`, 23cqw), and a circle through its rounded corners (24% radius) is this
 * many times its side across.
 */
const COVER_TILE_SHARE = 0.23;
const TILE_CIRCLE = 1.22;
/** The ring stands this far outside the tile, as the App Center's does around an app's tile. */
const RING_GAP_PX = 6;

/**
 * What an install looks like over the cover: dimmed, and the ring round the icon's tile — still
 * and filling while the amount is known, turning while it is not; no words on it, the button
 * says the percent — or the attention mark on it.
 */
function CoverInstall({ state, value }: { state: StoreCardInstall; value: number | null }) {
  const box = useRef<HTMLSpanElement>(null);
  const width = useMeasuredWidth(box);
  const ring =
    width > 0
      ? Math.round(width * COVER_TILE_SHARE * TILE_CIRCLE) + 2 * RING_GAP_PX
      : COVER_RING_PX;
  return (
    <span
      ref={box}
      aria-hidden
      data-store="install"
      data-state={state}
      className="absolute inset-0 grid place-items-center bg-canvas/60"
    >
      {state === "running" ? (
        <InstallRing size={ring} value={value} className="text-accent" />
      ) : (
        <span className="grid place-items-center rounded-full bg-canvas p-2 text-tone-attention-fg">
          <GlyphIcon d={ICONS.triangleAlert} size={ICON_SIZE.sectionMark} />
        </span>
      )}
    </span>
  );
}

export function StoreCard({
  layout = "card",
  cover,
  icon,
  version,
  install = null,
  installValue = null,
  title,
  titleHint,
  description,
  alert,
  meta,
  action,
  href,
  onOpen,
  children,
  className = "",
  ...rest
}: StoreCardProps) {
  const row = layout === "row";
  const name = (
    <span
      className="block truncate text-sm font-semibold text-fg"
      {...(titleHint !== undefined
        ? { "data-tooltip": titleHint, "data-tooltip-content": "code" }
        : {})}
    >
      {title}
    </span>
  );
  const line = (
    <span
      className={`mt-0.5 block truncate text-xs ${
        alert !== undefined ? "text-tone-attention-fg" : "text-fg-muted"
      }`}
      {...(alert !== undefined ? { "data-store": "alert" } : {})}
    >
      {alert ?? description}
    </span>
  );
  const opener = (openerClass: string, body: ReactNode) =>
    href !== undefined ? (
      <a href={href} onClick={onOpen} className={`${openerClass} no-underline`}>
        {body}
      </a>
    ) : (
      <button type="button" onClick={onOpen} className={openerClass}>
        {body}
      </button>
    );
  const facts = meta != null && (
    <span className="min-w-0 truncate text-xs text-fg-muted" data-store="meta">
      {meta}
    </span>
  );
  const press = (event: MouseEvent<HTMLElement>) => {
    if (onOpen !== undefined && bodyPress(event)) onOpen(event);
  };
  if (row) {
    return (
      <article
        {...rest}
        data-store="card"
        data-layout="row"
        onClick={press}
        className={`@container flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-muted py-3 ${className}`}
      >
        {opener(
          "flex min-w-0 flex-1 items-center gap-3 text-left",
          <>
            <span className="flex shrink-0">{icon}</span>
            <span className="block min-w-0 flex-1">
              {name}
              {line}
            </span>
          </>,
        )}
        {(facts || action != null) && (
          <div className="flex min-w-0 shrink-0 items-center gap-3 @max-[26rem]:basis-full">
            {facts}
            {action != null && <span className="ml-auto flex shrink-0">{action}</span>}
          </div>
        )}
        {children}
      </article>
    );
  }
  return (
    <Card
      {...rest}
      as="article"
      padding="none"
      interactive
      data-store="card"
      data-layout="card"
      onClick={press}
      className={`relative flex min-w-0 flex-col ${className}`}
    >
      {/* The card clips its corners, so the opener's focus ring is drawn inside its edge. */}
      {opener(
        "flex min-w-0 flex-col text-left focus-visible:-outline-offset-2",
        <>
          <span className="relative block" data-store="cover">
            {cover}
            {install !== null && <CoverInstall state={install} value={installValue} />}
          </span>
          <span className="block min-w-0 px-3 pt-2.5">
            {name}
            {line}
          </span>
        </>,
      )}
      <div className="flex min-w-0 flex-1 items-end gap-2 px-3 pb-3 pt-2">
        {facts}
        {action != null && <span className="ml-auto flex shrink-0">{action}</span>}
      </div>
      {/* After the opener, so it paints over the cover; the opener takes its presses. */}
      {version !== undefined && <span className="showcase showcase-card-version">{version}</span>}
      {children}
    </Card>
  );
}

/** The cards in a responsive grid, or the rows in a list of one or two columns. */
export function StoreGrid({
  layout = "card",
  one = false,
  className = "",
  children,
  ref,
  ...rest
}: HTMLAttributes<HTMLDivElement> & {
  layout?: StoreCardLayout;
  /** Rows in one column at any width: a list read top to bottom (what is installed). */
  one?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      {...rest}
      ref={ref}
      data-store="grid"
      data-layout={layout}
      className={`${
        layout === "row"
          ? `grid ${
              one
                ? "grid-cols-1"
                : "grid-cols-[repeat(auto-fill,minmax(min(100%,max(22rem,calc(50%_-_var(--spacing)*3_-_1px))),1fr))] gap-x-6"
            }`
          : "showcase-store-grid"
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** A store card's placeholder while a catalogue is read: the same box, nothing in it. */
export function StoreCardSkeleton({ layout = "card" }: { layout?: StoreCardLayout }) {
  const bar = "block rounded bg-line-muted";
  const text = (
    <span className="block min-w-0 flex-1 space-y-2 pt-1">
      <span className={`${bar} h-3 w-1/2`} />
      <span className={`${bar} h-2.5 w-5/6`} />
    </span>
  );
  return layout === "row" ? (
    <div aria-hidden className="flex gap-3 border-b border-line-muted py-3">
      <span
        className={`${bar} shrink-0 rounded-lg`}
        style={{ width: STORE_ROW_ICON_PX, height: STORE_ROW_ICON_PX }}
      />
      {text}
    </div>
  ) : (
    <Card aria-hidden padding="none" className="flex flex-col">
      <span className="block aspect-video bg-line-muted" />
      <span className="flex px-3 pb-10 pt-2.5">{text}</span>
    </Card>
  );
}
