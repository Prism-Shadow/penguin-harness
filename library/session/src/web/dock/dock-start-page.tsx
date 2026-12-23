/**
 * The dock's start page: the body of an open dock with no tabs, which a dock shows when it is
 * pulled open empty and when its last tab closes. One launch choice per entry in the caller's
 * order (the "+" menu's). A tall dock lays them as the kit's destination cards (`DestinationGrid`,
 * as the App Center does): the name at the top-left and the tool's full-colour icon at the
 * bottom-left. The bottom band, a short strip, sets them side by side in rows of the kit's ghost
 * `Button`, the same icon small before the name.
 *
 * The icon is the "+" menu's (`ToolIcon`): a tool we ship wears its crafted drawing; one without a
 * drawing (a plugin's panel) its own line glyph in white on a palette tile.
 *
 * The arrow keys, Home and End walk the choices as they are laid out. Swapped into a dock already on
 * screen (its last tab just closed), the page fades in with the rest of the surface (dock-frame's
 * `swapKey`).
 */
import {
  useRef,
  type ComponentType,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import {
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
  moveFocusInGrid,
} from "@prismshadow/penguin-kit";
import { useImagesSettled } from "@prismshadow/penguin-web/internal";
import { ToolIcon } from "./tool-icon";

export interface DockStartChoice {
  key: string;
  name: string;
  /** The tool's line glyph, for one with no drawing (`ToolIcon`). */
  icon: ComponentType;
  /** A tooltip that says more than the name: the shortcut that opens the same thing. */
  hint?: string;
  onLaunch: () => void;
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
  return (
    <div
      ref={ref}
      data-testid="dock-picker"
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      style={style}
      className={cn(
        "flex min-h-0 flex-1 overflow-x-hidden overflow-y-auto",
        leaving && "pointer-events-none absolute inset-x-0",
      )}
    >
      {horizontal ? (
        <ul
          ref={list}
          aria-label={label}
          onKeyDown={(event) => {
            moveFocusInGrid(event, event.currentTarget.querySelectorAll("button"));
          }}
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
                  <ToolIcon id={choice.key} icon={choice.icon} size={24} />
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
                    <ToolIcon id={choice.key} icon={choice.icon} size={40} />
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
