/**
 * The dock's start page: the body of an open dock with no tabs, which a dock shows when it is
 * pulled open empty and when its last tab closes. A home screen of what the dock can open, one
 * launch tile per choice in the caller's order (the "+" menu's), centred in the dock and scrolled
 * when the dock is too short. The right dock and full screen stack each icon over its name; the
 * bottom band sets them side by side in rows, which keep its few lines of height for the choices.
 *
 * Every tile is the choice's "+" row icon on the neutral tile: the start page is the dock's own
 * chrome, drawn in one ink, while the App Center keeps each app's own art. The arrow keys, Home
 * and End walk the tiles as they are laid out. `reveal` fades the page in when it is swapped into
 * a dock already on screen (its last tab just closed).
 */
import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
  Ref,
} from "react";
import { Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

export interface DockStartChoice {
  key: string;
  name: string;
  icon: ReactNode;
  /** A tooltip that says more than the name: the shortcut that opens the same thing. */
  hint?: string;
  onLaunch: () => void;
}

/**
 * Columns for `count` tiles at most `most` wide, evened out so the last row is as full as it can
 * be: seven tiles at most five a row lay out four and three, not five and two.
 */
function evenColumns(count: number, most: number): number {
  if (count <= 0) return 1;
  return Math.ceil(count / Math.ceil(count / most));
}

/** The most columns per width tier (the dock's narrow, medium and wide container). */
const TIERS = { tile: [3, 4, 5], row: [2, 3, 4] } as const;
const COLUMNS = {
  tile: "justify-center gap-x-1 gap-y-3 grid-cols-[repeat(var(--start-cols-0),minmax(0,7rem))] @md/start:grid-cols-[repeat(var(--start-cols-1),minmax(0,7rem))] @2xl/start:grid-cols-[repeat(var(--start-cols-2),minmax(0,7rem))]",
  row: "justify-center gap-x-3 gap-y-1 grid-cols-[repeat(var(--start-cols-0),minmax(0,13rem))] @xl/start:grid-cols-[repeat(var(--start-cols-1),minmax(0,13rem))] @3xl/start:grid-cols-[repeat(var(--start-cols-2),minmax(0,13rem))]",
};

/** The tile the focus moves to from `from` on `key`, reading the tiles' laid-out places. */
function nextTile(tiles: HTMLElement[], from: number, key: string): number | null {
  if (key === "Home") return 0;
  if (key === "End") return tiles.length - 1;
  if (key === "ArrowRight") return Math.min(tiles.length - 1, from + 1);
  if (key === "ArrowLeft") return Math.max(0, from - 1);
  if (key !== "ArrowDown" && key !== "ArrowUp") return null;
  const here = tiles[from]!.getBoundingClientRect();
  const down = key === "ArrowDown";
  // The nearest tile in the next row the right way, closest to this one's column.
  let best: number | null = null;
  let bestScore = Infinity;
  tiles.forEach((tile, index) => {
    const box = tile.getBoundingClientRect();
    const rowGap = down ? box.top - here.bottom : here.top - box.bottom;
    if (rowGap < -1) return;
    const score = rowGap * 1000 + Math.abs(box.left - here.left);
    if (index !== from && score < bestScore) {
      best = index;
      bestScore = score;
    }
  });
  return best;
}

export function DockStartPage({
  choices,
  horizontal,
  label,
  reveal = false,
  ref,
}: {
  choices: readonly DockStartChoice[];
  /** The bottom band: rows instead of tiles. */
  horizontal: boolean;
  /** The list's accessible name. */
  label: string;
  reveal?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const onKeyDown = (event: ReactKeyboardEvent<HTMLUListElement>) => {
    const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-launch-key]")];
    const from = tiles.indexOf(document.activeElement as HTMLElement);
    if (from < 0) return;
    const to = nextTile(tiles, from, event.key);
    if (to === null) return;
    event.preventDefault();
    tiles[to]?.focus();
  };
  const layout = horizontal ? "row" : "tile";
  const columns = Object.fromEntries(
    TIERS[layout].map((most, tier) => [`--start-cols-${tier}`, evenColumns(choices.length, most)]),
  ) as CSSProperties;
  return (
    <div ref={ref} data-testid="dock-picker" className="flex min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "@container/start m-auto w-full",
          horizontal ? "px-4 py-4" : "px-3 py-6",
          reveal && "motion-safe:animate-in motion-safe:fade-in-0",
        )}
      >
        <ul
          aria-label={label}
          onKeyDown={onKeyDown}
          style={columns}
          className={cn("grid", COLUMNS[layout])}
        >
          {choices.map((choice) => {
            const tile = (
              <button
                type="button"
                data-launch-key={choice.key}
                data-testid={`dock-pick-${choice.key}`}
                onClick={choice.onLaunch}
                className={cn(
                  "flex w-full rounded-lg outline-none transition-colors select-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  horizontal
                    ? "items-center gap-2 px-2 py-1 text-start"
                    : "flex-col items-center gap-2 px-1 py-2 text-center",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex shrink-0 items-center justify-center rounded-lg bg-muted text-foreground",
                    horizontal ? "size-7 [&_svg]:size-4" : "size-14 rounded-xl [&_svg]:size-7",
                  )}
                >
                  {choice.icon}
                </span>
                <span
                  className={cn(
                    "text-sm text-foreground",
                    horizontal
                      ? "min-w-0 flex-1 truncate"
                      : "line-clamp-2 w-full leading-snug break-words",
                  )}
                >
                  {choice.name}
                </span>
              </button>
            );
            return (
              <li key={choice.key} className="flex min-w-0">
                {choice.hint !== undefined ? (
                  <Tooltip>
                    <TooltipTrigger render={tile} />
                    <TooltipContent>{choice.hint}</TooltipContent>
                  </Tooltip>
                ) : (
                  tile
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
