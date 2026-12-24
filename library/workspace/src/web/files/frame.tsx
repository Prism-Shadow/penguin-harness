/**
 * The Files panel's frame, on the kit: whatever a browser of files that reads and edits in place
 * draws around its tree and its preview. Four pieces, each the caller's to place inside its own
 * root (which carries its drop handlers and its dialogs):
 *
 * - `useFilesLayout` measures the root's own width — a dock may give the panel far less room than
 *   the window — and decides whether the tree and the preview share the row, with the tree pane's
 *   width within the bounds that width allows.
 * - `FilesToolbar` is the one header row: the way back to the tree while one column shows the
 *   preview, else the tree's show/hide toggle; the path of what is open, read out and not
 *   navigable (the tree beside it is what navigates), folding its leading crumbs into a "…" so the
 *   row never wraps; then whatever the open file offers. An open find bar takes the path's place;
 *   in one column it takes a second line under the row instead, and the path stays. The toggle
 *   (a file-tree glyph, unlike the app's sidebar toggle that can sit beside it) keeps one name,
 *   "file tree", with its state on `aria-pressed` alone.
 * - `FilesPanes` lays the two out: wide, the tree and the preview share a kit `Resizable` group
 *   whose divider sets the tree's width in px and whose tree panel collapses to nothing (still
 *   mounted) while the tree is hidden; narrow, one column shows the tree or the preview, and the
 *   other stays mounted with none of the row. Anything the caller draws over both (drop feedback)
 *   is its children.
 * - `FilesAction` / `FilesToggle` are the icon controls every header of the panel uses: one size
 *   (the dock's bar action, a ghost `icon-sm` with the default glyph), the name in `aria-label` and
 *   in the tooltip, as an icon-only control needs it twice.
 * - `FILES_GUTTER` is the panel's one inset: the dock's `--dock-gutter` inside a dock, and the same
 *   12-unit inset on a page (the handbook), where no dock defines the token.
 *
 * The caller keeps the state — whether the tree is shown, the width the divider was dragged to,
 * and their persistence — and the words; the frame draws them.
 */
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type Ref,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import {
  BreadcrumbTrail,
  Button,
  DockSubBar,
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { ChevronLeftIcon, FolderIcon, FolderTreeIcon } from "lucide-react";
import { flushSync } from "react-dom";
import {
  PREVIEW_MIN_WIDTH,
  TREE_MIN_WIDTH,
  clampTreeWidth,
  defaultTreeWidth,
  hasNativeResizeObserver,
  isNarrowLayout,
  treeWidthCss,
} from "@prismshadow/penguin-web/internal";
import { LiveSize, useLiveSize } from "@prismshadow/penguin-ui";
import { reducedMotion, timing, useChildPresence, useSwapFade } from "../motion";

/**
 * The panel's inset at both ends of every row (bars, the tree's search row, captions): the dock's
 * gutter in a dock; a page has no `.pk-dock` to define it, so it falls back to the same step.
 */
export const FILES_GUTTER = "px-[var(--dock-gutter,calc(var(--spacing)*3))]";

/** The width of `ref`, live, kept current by a ResizeObserver; `initialWidth` (default 0) until measured. */
export function useElementWidth(ref: RefObject<HTMLElement | null>, initialWidth = 0): LiveSize {
  const [width] = useState(() => new LiveSize(initialWidth));
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    if (!hasNativeResizeObserver()) width.set(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    let first = true;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const next = entry?.borderBoxSize?.[0]?.inlineSize ?? entry?.contentRect.width;
      if (next === undefined) return;
      // The first size lands before the first paint whenever unmeasured or different from the seed,
      // so the frame never flashes a wrong-width layout (and skips flushSync when seed === measured).
      if (first && next !== width.value) flushSync(() => width.set(next));
      else width.set(next);
      first = false;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, width]);
  return width;
}

/**
 * How a files browser lays out at its measured width. The two widths change on every frame of a
 * drag, so they stay outside React's state: the browser renders when `narrow` changes, and the
 * split alone follows the widths.
 */
export interface FilesLayout {
  /** Too narrow for the tree beside the preview: one column holds one of them. */
  narrow: boolean;
  /** The root's width in px, live; 0 until measured. */
  width: LiveSize;
  /** The width the tree was given by hand, live; null until it was. */
  treeWidth: LiveSize;
}

/** The text size as a multiple of the usual one (the setting scales the root's font). */
function textScale(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
}

/** Measures `ref` and lays a files browser out at its width, with the tree at `treeWidth` when it was ever dragged. */
export function useFilesLayout(
  ref: RefObject<HTMLElement | null>,
  treeWidth: LiveSize,
  initialWidth = 0,
): FilesLayout {
  const width = useElementWidth(ref, initialWidth);
  const narrow = useLiveSize(width, (px) => isNarrowLayout(px ?? 0, textScale()));
  return useMemo(() => ({ narrow, width, treeWidth }), [narrow, width, treeWidth]);
}

/** The tree pane's width on a wide frame of this size: the dragged one, else the default, within bounds. */
function treeWidthFor(layout: FilesLayout): number {
  const room = layout.width.value ?? 0;
  return clampTreeWidth(layout.treeWidth.value ?? defaultTreeWidth(room), room);
}

/** An icon action of the panel: its name is its accessible name and its tooltip. */
export function FilesAction({
  label,
  hint,
  className,
  render,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label"> & {
  label: string;
  /** The tooltip, when it says more than the name (a shortcut). */
  hint?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            className={cn("shrink-0 text-muted-foreground hover:text-foreground", className)}
            render={render}
            {...props}
          />
        }
      />
      <TooltipContent>{hint ?? label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * An icon action that opens a menu: `trigger` is the menu's trigger part (the kit's
 * `DropdownMenuTrigger`), which renders the same icon button under the tooltip.
 */
export function FilesMenuAction({
  label,
  trigger: Trigger,
  fits = false,
  children,
}: {
  label: string;
  trigger: ComponentType<{ render?: ReactElement; children?: ReactNode }>;
  /** Drawn or not with the room there is: it fades as the sidebar folds. */
  fits?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Trigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={label}
                data-fits={fits ? "" : undefined}
                className="shrink-0 text-muted-foreground hover:text-foreground"
              />
            }
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Icon actions that stay on one line together: a bar that wraps never leaves one alone. */
export function FilesActionGroup({
  className,
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  useChildPresence(ref);
  return (
    <span ref={ref} className={cn("flex shrink-0 items-center gap-1", className)}>
      {children}
    </span>
  );
}

/**
 * An icon toggle of the panel: the same ghost `icon-sm` button as `FilesAction` (the kit's Toggle
 * has no icon size), its state on `aria-pressed`, pressed drawn as a resting fill the way the kit's
 * find-bar toggles draw it. The name stays; the tooltip may swap.
 */
export function FilesToggle({
  label,
  hint,
  pressed,
  onPressedChange,
  disabled,
  className,
  ref,
  children,
}: {
  label: string;
  hint?: string;
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** The button itself, to give it the keyboard. */
  ref?: Ref<HTMLButtonElement>;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            ref={ref}
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            aria-pressed={pressed}
            disabled={disabled}
            onClick={() => onPressedChange(!pressed)}
            className={cn(
              "shrink-0 text-muted-foreground hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground",
              className,
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{hint ?? label}</TooltipContent>
    </Tooltip>
  );
}

/** The path of what is open, read out and not navigable; its leading crumbs fold into a "…". */
export function FilesPath({
  crumbs,
  title,
  className,
}: {
  /** Root first: the root is drawn with a folder mark, as the name of the place the tree shows. */
  crumbs: readonly string[];
  /** The whole path, for the strip's accessible description. */
  title?: string;
  className?: string;
}) {
  // Opening another file fades the new path in where the old one stood.
  const trail = useRef<HTMLElement>(null);
  useSwapFade(trail, crumbs.join("/"));
  return (
    <BreadcrumbTrail
      ref={trail}
      aria-label={title}
      className={cn("min-w-0 flex-1", className)}
      items={crumbs.map((label, index) => ({
        label:
          index === 0 ? (
            <span className="inline-flex min-w-0 items-center gap-1.5 align-bottom">
              <FolderIcon aria-hidden className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{label}</span>
            </span>
          ) : (
            label
          ),
      }))}
    />
  );
}

export interface FilesToolbarProps {
  layout: FilesLayout;
  /** One column showing the preview: the way back to the tree stands where the toggle would. */
  previewShown: boolean;
  onBack: () => void;
  treeVisible: boolean;
  onTreeVisibleChange: (visible: boolean) => void;
  /** The tree's toggle: where the keyboard goes when the divider folds the tree away. */
  treeToggleRef?: Ref<HTMLButtonElement>;
  labels: {
    /** The way back to the tree in one column. */
    back: string;
    /** The tree toggle's name and tooltip; whether the tree is shown is its `aria-pressed`. */
    tree: string;
  };
  /** The path of what is open, root first. */
  crumbs: readonly string[];
  /** The whole path. */
  crumbTitle?: string;
  /** After the path: what the open file offers. */
  children?: ReactNode;
  /** An open find bar: drawn in the path's place, or under the row in one column. */
  find?: ReactNode;
  /** In a dock, under the dock's own header: the kit's compact sub-bar, not a pane header. */
  compact?: boolean;
}

export function FilesToolbar({
  layout,
  previewShown,
  onBack,
  treeVisible,
  onTreeVisibleChange,
  treeToggleRef,
  labels,
  crumbs,
  crumbTitle,
  children,
  find,
  compact = false,
}: FilesToolbarProps) {
  const findOpen = find !== undefined && find !== null && find !== false;
  const narrowPreview = layout.narrow && previewShown;
  const hasActions = children !== undefined && children !== null && children !== false;
  // The find bar and the path share one cell: the one that takes it fades in over the other. In one
  // column the cell and the group around it draw no box, so their parts are items of the bar
  // itself and the find takes its last line. It is one element in both, and typing goes on in it
  // as the panel narrows.
  const pathCell = useRef<HTMLDivElement>(null);
  useSwapFade(pathCell, findOpen);
  // The file's actions come and go with its mode (Source, Edit): each fades in and out in place.
  const actions = useRef<HTMLDivElement>(null);
  useChildPresence(actions, hasActions);
  return (
    <div className="@container/files-bar shrink-0 border-b">
      {/* The kit's sub-bar: the pane-header height under the dock's own header. In one column
          the file's actions take a second line, so there the height is a floor. The rule is
          this wrapper's (the find row sits above it), so a page's bar gives up the rule's pixel:
          bar and rule together are one pane header, and the rule lands on the line of the
          header beside it (a channel's, a chat's). */}
      <DockSubBar
        {...(compact ? { size: "sm" as const } : {})}
        className={cn(
          "border-b-0",
          FILES_GUTTER,
          narrowPreview
            ? cn(
                "h-auto flex-wrap py-1",
                compact ? "min-h-9" : "min-h-[calc(var(--pane-header-height)-1px)]",
              )
            : cn("flex-nowrap", !compact && "h-[calc(var(--pane-header-height)-1px)]"),
        )}
      >
        <div
          className={
            narrowPreview ? "contents" : "flex min-w-0 flex-1 flex-nowrap items-center gap-1"
          }
        >
          {narrowPreview && (
            <FilesAction label={labels.back} onClick={onBack}>
              <ChevronLeftIcon />
            </FilesAction>
          )}
          {!layout.narrow && (
            <FilesToggle
              ref={treeToggleRef}
              label={labels.tree}
              pressed={treeVisible}
              onPressedChange={onTreeVisibleChange}
            >
              <FolderTreeIcon />
            </FilesToggle>
          )}
          <div
            ref={pathCell}
            className={narrowPreview ? "contents" : "flex min-w-0 flex-1 items-center"}
          >
            {(!findOpen || narrowPreview) && (
              <div className="flex min-w-0 flex-1 items-center">
                <FilesPath crumbs={crumbs} title={crumbTitle} className="px-1 text-sm" />
              </div>
            )}
            {findOpen && (
              <div
                className={cn("flex", narrowPreview ? "order-1 w-full pb-0.5" : "min-w-0 flex-1")}
              >
                {find}
              </div>
            )}
          </div>
        </div>
        {hasActions && (
          <div
            ref={actions}
            className={cn(
              "flex items-center gap-1 empty:hidden",
              // On its own line in one column, still end-aligned: the shared actions keep their
              // places at the row's end whatever comes and goes before them.
              narrowPreview ? "w-full flex-wrap justify-end pb-0.5" : "shrink-0 flex-nowrap",
            )}
          >
            {children}
          </div>
        )}
      </DockSubBar>
    </div>
  );
}

export interface FilesPanesProps {
  layout: FilesLayout;
  /** One column: the tree is what it shows (no file is open). */
  treeAlone: boolean;
  treeVisible: boolean;
  tree: ReactNode;
  preview: ReactNode;
  /** The divider's accessible name. */
  dividerLabel: string;
  /** The width to keep once a drag or a key is done with, already within bounds. */
  onTreeWidthCommit?: (px: number) => void;
  /**
   * The divider was drawn or keyed past the tree's narrowest width, and leaves with the tree.
   * `focused` says whether it held the keyboard, which then needs another place.
   */
  onTreeCollapsed?: (focused: boolean) => void;
  /** Drawn over both panes: drop feedback. */
  children?: ReactNode;
}

export function FilesPanes({
  layout,
  treeAlone,
  treeVisible,
  tree,
  preview,
  dividerLabel,
  onTreeWidthCommit,
  onTreeCollapsed,
  children,
}: FilesPanesProps) {
  return (
    <div className="relative flex min-h-0 flex-1">
      <TreeSplit
        layout={layout}
        treeAlone={treeAlone}
        treeVisible={treeVisible}
        tree={tree}
        preview={preview}
        dividerLabel={dividerLabel}
        onTreeWidthCommit={onTreeWidthCommit}
        onTreeCollapsed={onTreeCollapsed}
      />
      {children}
    </div>
  );
}

const TREE_PANEL = "files-tree";

/** The panel handle of the tree pane: collapse and expand it, and resize it. */
type PanelHandle =
  NonNullable<ComponentProps<typeof ResizablePanel>["panelRef"]> extends Ref<infer H>
    ? NonNullable<H>
    : never;

/**
 * Both panes, mounted in either layout: going from two columns to one gives the row to one pane
 * and none to the other, so the open file keeps its scroll, its caret and what is typed in it.
 */
function TreeSplit({
  layout,
  treeAlone,
  treeVisible,
  tree,
  preview,
  dividerLabel,
  onTreeWidthCommit,
  onTreeCollapsed,
}: Omit<FilesPanesProps, "children">): ReactElement {
  const { narrow } = layout;
  const treeShown = narrow ? treeAlone : treeVisible;
  const previewShown = !narrow || !treeAlone;
  /** What the tree mounts with. It stays: a panel whose size props change is registered anew, which ends a drag. */
  const [initialWidth] = useState(() => (treeVisible ? treeWidthFor(layout) : 0));
  const panel = useRef<PanelHandle | null>(null);
  const treeEl = useRef<HTMLDivElement | null>(null);
  const previewEl = useRef<HTMLDivElement | null>(null);
  const handleEl = useRef<HTMLDivElement | null>(null);
  /** The tree's content: held at the open width while the pane folds, so nothing in it reflows. */
  const treeBody = useRef<HTMLDivElement | null>(null);
  /** The width the open tree was last given, by the frame or by hand. */
  const given = useRef(initialWidth);
  // The divider leaves the row once the tree has folded away, not before.
  const [dividerShown, setDividerShown] = useState(treeVisible);
  const folding = useRef<Animation[]>([]);
  /** While the panes spring, the sizes the panel reports are frames of the motion, not widths. */
  const springing = useRef(false);
  /** Whether the tree stands open beside the preview, for what runs outside a render. */
  const open = useRef(false);
  open.current = treeVisible && !narrow;
  /**
   * Gives the open tree its width in CSS (`treeWidthCss`), or `px` while the divider is dragged.
   * The panels' own shares are written after the row was laid out at a new size and would have it
   * laid out again, in every frame of a drag of the frame's edge. So they hold only while the
   * panes spring, and otherwise follow along without a say (`data-rest`).
   */
  const rest = useCallback(
    (px?: number) => {
      const tree = treeEl.current;
      if (tree === null) return;
      const still = open.current && !springing.current;
      tree.toggleAttribute("data-rest", still);
      tree.style.width = still
        ? px === undefined
          ? treeWidthCss(layout.treeWidth.value)
          : `${px}px`
        : "auto";
    },
    [layout],
  );
  /** The tree's px in the panels' shares, which are ahead of the page here. */
  const shareOf = (shares: Record<string, number>): number =>
    ((shares[TREE_PANEL] ?? 0) / 100) *
    ((treeEl.current?.offsetWidth ?? 0) + (previewEl.current?.offsetWidth ?? 0));
  // The panel keeps the open tree's pixels as the frame changes size. Where the frame asks for
  // another width (a default is a share of the frame, a dragged one gives way to the preview and
  // comes back), the panel is told, and nothing here renders.
  const follow = useCallback(() => {
    const handle = panel.current;
    if (isNarrowLayout(layout.width.value ?? 0, textScale())) {
      given.current = 0;
      return;
    }
    if (handle === null || springing.current || handle.isCollapsed()) return;
    const width = treeWidthFor(layout);
    if (width === given.current) return;
    given.current = width;
    handle.resize(width);
  }, [layout]);
  useLayoutEffect(() => {
    follow();
    return layout.width.subscribe(follow);
  }, [follow, layout]);
  // The toggle drives the panel: hidden collapses it to nothing (the tree stays mounted). The two
  // panes' shares spring from where they stand to where the panel put them, the tree fading as
  // it folds and unfolds; under reduced motion nothing travels, the tree only fades.
  useLayoutEffect(() => {
    const handle = panel.current;
    if (handle === null) return;
    const collapse = !treeVisible && !handle.isCollapsed();
    const expand = treeVisible && handle.isCollapsed();
    if (!collapse && !expand) {
      setDividerShown(treeVisible);
      rest();
      return;
    }
    if (treeVisible) setDividerShown(true);
    if (narrow) {
      // One column: the row is not shared, so nothing moves.
      if (collapse) handle.collapse();
      else handle.expand();
      setDividerShown(treeVisible);
      rest();
      return;
    }
    // From here to the end of the motion the shares hold, starting where the tree stands.
    springing.current = true;
    rest();
    const tree = treeEl.current;
    const pane = previewEl.current;
    const grow = (el: HTMLElement) => parseFloat(getComputedStyle(el).flexGrow) || 0;
    const from = tree !== null && pane !== null ? { tree: grow(tree), pane: grow(pane) } : null;
    for (const running of folding.current) running.cancel();
    folding.current = [];
    // The tree keeps the layout of its open width through the fold (as the dock lays a closing
    // pane out at full size): the pane clips it, its header never swaps to the narrow one.
    const body = treeBody.current;
    const hold = (px: number) => {
      if (body !== null && px > 0) body.style.minWidth = `${px}px`;
    };
    if (collapse && tree !== null) hold(tree.getBoundingClientRect().width);
    if (collapse) {
      handle.collapse();
    } else {
      given.current = treeWidthFor(layout);
      handle.resize(given.current);
    }
    const done = () => {
      springing.current = false;
      if (body !== null) body.style.minWidth = "";
      if (!treeVisible) setDividerShown(false);
      rest();
      follow();
    };
    if (tree === null || pane === null || from === null || typeof tree.animate !== "function") {
      done();
      return;
    }
    const fadeTiming = timing("effects-fast");
    const reduced = reducedMotion();
    const moveTiming = reduced ? fadeTiming : timing("spatial-default");
    if (!moveTiming.duration) {
      done();
      return;
    }
    const run = () => {
      // The hold first: what the panel wrote shows only once it is gone.
      for (const running of folding.current) running.cancel();
      const to = { tree: grow(tree), pane: grow(pane) };
      // Unfolding, the width it opens to is the one the panel just laid out.
      if (expand) hold(tree.getBoundingClientRect().width);
      const motions: Animation[] = [];
      if (!reduced) {
        // Both shares move together, so the group's sum (what the panels measure by) holds.
        motions.push(
          tree.animate(
            { flexGrow: [from.tree, to.tree], overflow: ["hidden", "hidden"] },
            moveTiming,
          ),
          pane.animate({ flexGrow: [from.pane, to.pane] }, moveTiming),
        );
      } else if (collapse) {
        // Reduced: the tree fades where it stands, then the preview takes its place.
        motions.push(
          tree.animate({ flexGrow: [from.tree, from.tree] }, fadeTiming),
          pane.animate({ flexGrow: [from.pane, from.pane] }, fadeTiming),
        );
      }
      motions.push(
        tree.animate(
          { opacity: collapse ? [1, 0] : [0, 1] },
          collapse ? { ...fadeTiming, fill: "forwards" } : moveTiming,
        ),
      );
      const divider = handleEl.current;
      if (divider !== null) {
        motions.push(
          divider.animate(
            { opacity: collapse ? [1, 0] : [0, 1] },
            { ...fadeTiming, fill: collapse ? "forwards" : "none" },
          ),
        );
      }
      folding.current = motions;
      void Promise.all(motions.map((m) => m.finished)).then(
        () => {
          // The tree's fade held it at 0 until it folded away: it rests visible (and collapsed).
          for (const m of motions) m.cancel();
          folding.current = [];
          done();
        },
        () => {},
      );
    };
    // The panel writes its new shares in a render of its own: start once they land.
    if (grow(tree) !== from.tree) {
      run();
      return;
    }
    folding.current = [
      tree.animate({ flexGrow: [from.tree, from.tree] }, { duration: moveTiming.duration }),
      pane.animate({ flexGrow: [from.pane, from.pane] }, { duration: moveTiming.duration }),
    ];
    const observer = new MutationObserver(() => {
      observer.disconnect();
      run();
    });
    observer.observe(tree, { attributes: true, attributeFilter: ["style"] });
    return () => {
      observer.disconnect();
      springing.current = false;
    };
  }, [treeVisible, narrow, layout, follow, rest]);
  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className={cn(
        "min-h-0 min-w-0 flex-1",
        // One column: the shares stay as they are and neither is drawn.
        "[&>[data-row=all]]:grow! [&>[data-row=none]]:grow-0! [&>[data-row=none]]:overflow-hidden!",
        "[&>[data-row=none]]:[content-visibility:hidden]",
        // At rest the tree has its own width and the preview the remainder (`rest`).
        "[&>[data-rest]]:grow-0! [&>[data-rest]]:shrink-0! [&>[data-rest]]:basis-auto! [&>[data-rest]~[data-panel]]:grow!",
      )}
      // The shares also change with the frame's width: only a divider under the pointer sets px.
      onLayoutChange={(shares) => {
        if (handleEl.current?.dataset["separator"] === "active") rest(shareOf(shares));
      }}
      // A drag let go or a key pressed.
      onLayoutChanged={(shares, { isUserInteraction }) => {
        if (!isUserInteraction) return;
        const px = Math.round(shareOf(shares));
        if (px <= 0) {
          const divider = handleEl.current;
          onTreeCollapsed?.(divider !== null && divider === divider.ownerDocument.activeElement);
          return;
        }
        given.current = clampTreeWidth(px, layout.width.value ?? 0);
        layout.treeWidth.set(given.current);
        rest();
        onTreeWidthCommit?.(given.current);
      }}
    >
      <ResizablePanel
        id={TREE_PANEL}
        panelRef={panel}
        elementRef={treeEl}
        defaultSize={initialWidth}
        minSize={TREE_MIN_WIDTH}
        groupResizeBehavior="preserve-pixel-size"
        collapsible
        collapsedSize={0}
        data-row={narrow ? (treeShown ? "all" : "none") : undefined}
        // Hidden, the tree stays mounted with what it holds, out of reach of focus and readers.
        inert={!treeShown}
        aria-hidden={!treeShown || undefined}
        className="flex min-h-0 flex-col"
      >
        <div ref={treeBody} className="flex min-h-0 flex-1 flex-col">
          {tree}
        </div>
      </ResizablePanel>
      <ResizableHandle
        withHandle
        disableDoubleClick
        elementRef={handleEl}
        aria-label={dividerLabel}
        className={dividerShown && !narrow ? "" : "hidden"}
      />
      <ResizablePanel
        id="files-preview"
        elementRef={previewEl}
        minSize={PREVIEW_MIN_WIDTH}
        data-row={narrow ? (previewShown ? "all" : "none") : undefined}
        inert={!previewShown}
        aria-hidden={!previewShown || undefined}
        className="flex min-h-0 min-w-0 flex-col"
      >
        {preview}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
