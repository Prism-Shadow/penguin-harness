/**
 * The start page: the body of an open dock with no tabs, one launch choice per entry of the "+"
 * menu. A tall dock lays them as the kit's destination cards, the bottom band as rows of small
 * buttons. The arrow keys, Home and End walk them as they are laid out.
 */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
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
  fadeIn,
  fadeOut,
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

/**
 * The start page that takes the last tab's place fades in, and takes the focus the closed tab's ×
 * had, never one that is elsewhere. A pick on it fades it out over the tabs that fade in from the
 * same frame, lifted out of the flow and out of reach.
 */
export function useStartPageSwap(
  root: RefObject<HTMLElement | null>,
  hasTabs: boolean,
  open: boolean,
) {
  const startRef = useRef<HTMLDivElement | null>(null);
  const startLabelRef = useRef<HTMLSpanElement | null>(null);
  const [hadTabs, setHadTabs] = useState(hasTabs);
  const [swappedIn, setSwappedIn] = useState(false);
  const [startEntries, setStartEntries] = useState(0);
  const [tabEntries, setTabEntries] = useState(0);
  const [startLeaving, setStartLeaving] = useState<CSSProperties | null>(null);
  if (hadTabs !== hasTabs) {
    setHadTabs(hasTabs);
    setSwappedIn(!hasTabs && open);
    if (!hasTabs) {
      setStartLeaving(null);
      if (open) setStartEntries((n) => n + 1);
    } else {
      if (open) setTabEntries((n) => n + 1);
      // Read while the page still sits in the flow: this render comes before the commit that
      // shows the tabs.
      const page = startRef.current;
      setStartLeaving(
        open && page !== null
          ? { top: page.offsetTop, height: page.offsetHeight, width: page.offsetWidth }
          : null,
      );
    }
  }
  const coveredPaneRef = useRef<HTMLDivElement | null>(null);
  const leaving = startLeaving !== null;
  useLayoutEffect(() => {
    if (!leaving) return;
    if (coveredPaneRef.current) fadeIn(coveredPaneRef.current);
    const outs = [startRef.current, startLabelRef.current]
      .map((el) => (el ? fadeOut(el, "effects-through") : undefined))
      .filter((animation): animation is Animation => animation !== undefined);
    let done = false;
    void Promise.all(outs.map((animation) => animation.finished)).then(
      () => {
        // Gone in the frame its fade ends, not a render later.
        if (!done) flushSync(() => setStartLeaving(null));
      },
      () => {},
    );
    return () => {
      done = true;
      for (const animation of outs) animation.cancel();
    };
  }, [leaving]);

  useEffect(() => {
    if (!swappedIn) return;
    const focused = document.activeElement;
    if (focused !== null && focused !== document.body && !root.current?.contains(focused)) return;
    startRef.current?.querySelector<HTMLElement>("[data-launch-key]")?.focus();
  }, [root, swappedIn]);
  return {
    pageRef: startRef,
    labelRef: startLabelRef,
    paneRef: coveredPaneRef,
    /** The place of a start page on its way out; null when none is. */
    leaving: startLeaving,
    startEntries,
    tabEntries,
  };
}
