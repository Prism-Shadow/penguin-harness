/**
 * The dock's start page: the body of an open dock with no tabs, which a dock shows when it is
 * pulled open empty and when its last tab closes. One launch choice per entry in the caller's
 * order (the "+" menu's). A tall dock lays them as the kit's destination cards (`DestinationGrid`,
 * as the App Center does): the name at the top-left and the tool's full-colour icon at the
 * bottom-left. The bottom band, a short strip, sets them side by side in rows of the kit's ghost
 * `Button`, the same icon small before the name.
 *
 * The icon is the kit's `AppIcon` by the choice's key, a dock panel's kind, which is the tool's
 * app id (main's naming: `terminal`, `workspace`, `builtin-browser`, `app-center`): a tool we
 * ship wears its crafted drawing; one without a drawing (a plugin's panel) wears its own line
 * glyph in white on a palette tile.
 *
 * The arrow keys, Home and End walk the tiles as they are laid out. Swapped into a dock already on
 * screen (its last tab just closed), the page fades in with the rest of the surface (dock-frame's
 * `swapKey`).
 */
import {
  useMemo,
  useRef,
  type ComponentProps,
  type ComponentType,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import {
  AppIcon,
  Button,
  DestinationCard,
  DestinationCardIcon,
  DestinationCardTitle,
  DestinationGrid,
  DestinationItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { markHueOf, useImagesSettled } from "@prismshadow/penguin-web/internal";

/** A choice's icon: its tool's drawing, else its line glyph white on a tile. */
function ChoiceIcon({ choice, size }: { choice: DockStartChoice; size: number }) {
  // One glyph component per choice (its icon is fresh JSX on every render, so it is read from a
  // ref): a re-render redraws the mark but never remounts it.
  const icon = useRef(choice.icon);
  icon.current = choice.icon;
  const mark = useMemo<ComponentType<ComponentProps<"svg">>>(
    () => () => (
      <span aria-hidden className="flex [&_svg]:size-full">
        {icon.current}
      </span>
    ),
    [],
  );
  return <AppIcon app={choice.key} mark={mark} hue={markHueOf(choice.key)} size={size} />;
}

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
  leaving = false,
  style,
  ref,
}: {
  choices: readonly DockStartChoice[];
  /** The bottom band: rows instead of tiles. */
  horizontal: boolean;
  /** The list's accessible name. */
  label: string;
  /**
   * On its way out (a tile was picked and the tabs are coming in): lifted out of the flow at the
   * place `style` gives, out of reach and out of the accessibility tree while it fades.
   */
  leaving?: boolean;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}) {
  // The choices show once their icons have loaded (or after a short cap), so the cards and their
  // pictures paint together; transparent meanwhile, never hidden, so the first card can take
  // the focus the closed tab's × had.
  const list = useRef<HTMLUListElement>(null);
  const settled = useImagesSettled(list, true, 300);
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
    <div
      ref={ref}
      data-testid="dock-picker"
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      style={style}
      className={cn(
        "flex min-h-0 flex-1 overflow-y-auto",
        leaving && "pointer-events-none absolute inset-x-0",
      )}
    >
      {horizontal ? (
        <ul
          ref={list}
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cn(
            // Up to three columns, by the panel's own width (a sidebar can leave it a phone's in a
            // wide window) and by the text size; a name that still has no room takes two lines.
            "m-auto grid w-full grid-cols-[repeat(auto-fill,minmax(max(7.75rem,(100%-2*var(--spacing))/3),1fr))] gap-1 px-(--dock-gutter) py-3",
            !settled && "opacity-0",
          )}
        >
          {choices.map((choice) => (
            <li key={choice.key} className="min-w-0">
              {withHint(
                choice,
                <Button
                  variant="ghost"
                  data-launch-key={choice.key}
                  data-testid={`dock-pick-${choice.key}`}
                  onClick={choice.onLaunch}
                  className="h-auto w-full justify-start gap-3 px-2 py-1.5 text-start font-normal whitespace-normal"
                >
                  <ChoiceIcon choice={choice} size={24} />
                  <span className="min-w-0 flex-1 text-sm wrap-anywhere">{choice.name}</span>
                </Button>,
              )}
            </li>
          ))}
        </ul>
      ) : (
        <DestinationGrid
          ref={list}
          aria-label={label}
          onKeyDown={onKeyDown}
          className={cn("m-auto w-full px-(--dock-gutter) py-6", !settled && "opacity-0")}
        >
          {choices.map((choice) => (
            <DestinationItem key={choice.key}>
              {withHint(
                choice,
                <DestinationCard
                  data-launch-key={choice.key}
                  data-testid={`dock-pick-${choice.key}`}
                  onClick={choice.onLaunch}
                >
                  <DestinationCardTitle>{choice.name}</DestinationCardTitle>
                  <DestinationCardIcon>
                    <ChoiceIcon choice={choice} size={40} />
                  </DestinationCardIcon>
                </DestinationCard>,
              )}
            </DestinationItem>
          ))}
        </DestinationGrid>
      )}
    </div>
  );
}

/** The choice's control, under the hint that names its shortcut when it has one. */
function withHint(choice: DockStartChoice, control: ReactElement) {
  if (choice.hint === undefined) return control;
  return (
    <Tooltip>
      <TooltipTrigger render={control as ReactElement} />
      <TooltipContent>{choice.hint}</TooltipContent>
    </Tooltip>
  );
}
