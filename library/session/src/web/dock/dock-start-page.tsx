/**
 * The start page: the body of an open dock with no tabs, one launch choice per entry of the "+"
 * menu. A tall dock lays them as the kit's destination cards, the bottom band as rows of small
 * buttons. The arrow keys, Home and End walk them as they are laid out.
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
   * On its way out (a tile was picked): lifted out of the flow at the place `style` gives, out of
   * reach while it fades.
   */
  leaving?: boolean;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
}) {
  // The choices show once their icons have loaded, or after a short cap; transparent until then,
  // never hidden, so the first card can take the focus.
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
                  align="start"
                  touch
                  data-launch-key={choice.key}
                  data-testid={`dock-pick-${choice.key}`}
                  onClick={choice.onLaunch}
                  className="gap-3"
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
