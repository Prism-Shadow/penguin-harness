/**
 * The dock's start page: the body of an open dock with no tabs, which a dock shows when it is
 * pulled open empty and when its last tab closes. It is the kit's "Start page of an empty Dock"
 * block: one launch tile per choice in the caller's order (the "+" menu's), a tall dock stacking
 * each icon over its name and the bottom band setting them side by side in rows. Each tile is the
 * kit's ghost `Button`, its icon on a card-coloured square.
 *
 * The arrow keys, Home and End walk the tiles as they are laid out. `reveal` fades the page in
 * when it is swapped into a dock already on screen (its last tab just closed).
 */
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, Ref } from "react";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";

export interface DockStartChoice {
  key: string;
  name: string;
  icon: ReactNode;
  /** A tooltip that says more than the name: the shortcut that opens the same thing. */
  hint?: string;
  onLaunch: () => void;
}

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
  return (
    <div ref={ref} data-testid="dock-picker" className="flex min-h-0 flex-1 overflow-y-auto">
      <ul
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn(
          "m-auto grid w-full gap-1",
          horizontal
            ? "grid-cols-2 px-(--dock-gutter) py-3 sm:grid-cols-3"
            : "max-w-80 grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] px-(--dock-gutter) py-6",
          reveal && "motion-safe:animate-in motion-safe:fade-in-0",
        )}
      >
        {choices.map((choice) => {
          const tile = (
            <Button
              variant="ghost"
              data-launch-key={choice.key}
              data-testid={`dock-pick-${choice.key}`}
              onClick={choice.onLaunch}
              className={cn(
                "h-auto w-full font-normal whitespace-normal",
                horizontal
                  ? "justify-start gap-3 px-2 py-1.5 text-start"
                  : "flex-col gap-2 px-1 py-2 text-center",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex shrink-0 items-center justify-center border bg-card text-foreground",
                  horizontal ? "size-8 rounded-lg [&_svg]:size-4" : "size-11 rounded-xl [&_svg]:size-5",
                )}
              >
                {choice.icon}
              </span>
              <span
                className={cn(
                  "text-sm",
                  horizontal
                    ? "min-w-0 flex-1 truncate"
                    : "line-clamp-2 w-full leading-snug wrap-break-word",
                )}
              >
                {choice.name}
              </span>
            </Button>
          );
          return (
            <li key={choice.key} className="min-w-0">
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
  );
}
