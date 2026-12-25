/**
 * The Plugins tab's list shapes, written as the kit's lists are (the sub-page-bar block): a row
 * is an `Item` in a bordered `ItemGroup`, rows ruled by `ItemSeparator`; an empty list is an
 * `Empty`; a wait is skeleton rows; a section that folds is the kit's `Fold` around a list; a
 * status is the kit's `Status`; and a row another sub-page points at keeps a mark for a moment.
 *
 * A row's title is a link-styled button opening what the row stands for, and the description
 * under it says what that button opens; a press anywhere else on the row that is not one of its
 * controls does the same (the caller's `onBodyClick`). Marks after the title (a plugin's source,
 * a hook package's hook points, a status) wrap under it rather than truncate.
 */
import {
  Children,
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentType,
  type MouseEventHandler,
  type ReactNode,
} from "react";
import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  InsetGroupContent,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  Status,
  cn,
} from "@prismshadow/penguin-kit";
import { DownloadIcon } from "lucide-react";
import {
  MENU_KEY,
  PluginIcon,
  S,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";
import { Loading, Tip } from "./kit-parts";
import type { PartSource } from "./plugins-subpages";

/** How long a pointed-at row stays marked, in ms. */
const MARK_MS = 2000;

/**
 * The row another sub-page just pointed at: `mark(key)` marks it for a moment, then the mark
 * clears. Marking the same key again restarts the moment.
 */
export function useMarkedRow<K>(): { marked: K | null; mark: (key: K) => void } {
  const [state, setState] = useState<{ key: K } | null>(null);
  useEffect(() => {
    if (state === null) return;
    const timer = setTimeout(() => setState(null), MARK_MS);
    return () => clearTimeout(timer);
  }, [state]);
  const mark = useCallback((key: K) => setState({ key }), []);
  return { marked: state === null ? null : state.key, mark };
}

export interface PartRowProps {
  /** The row's tile: a plugin's, a Skill's or a workbench's icon. */
  leading?: ReactNode;
  /** `icon`: `leading` is a bare icon, drawn on the kit's icon tile. */
  leadingVariant?: "default" | "icon";
  title: ReactNode;
  /** Marks right after the title: a status, a source, tags. */
  titleTrail?: ReactNode;
  description?: ReactNode;
  /** A quiet fact before the actions: a version. */
  meta?: ReactNode;
  trailing?: ReactNode;
  /**
   * A minimum width for the trailing actions, end-aligned inside it (a class such as `min-w-30`):
   * a list whose rows carry different action sets passes the widest common set, so every row's
   * `meta` ends on one x.
   */
  trailingSlot?: string;
  /** The title's button: opens what the row stands for. */
  onClick?: () => void;
  /** A press on the row's body, outside its controls. */
  onBodyClick?: MouseEventHandler<HTMLElement>;
  /** The row's menu: a right-click on it, and the `RowMenu` among its trailing actions. */
  getItems?: () => readonly RowActionItem[];
  /** Pointed at from another sub-page: brought into view, focused and tinted for a moment. */
  marked?: boolean;
}

const NO_ITEMS = (): readonly RowActionItem[] => [];

/** Whether a slot has something to draw. */
const shown = (node: ReactNode): boolean => node !== undefined && node !== null && node !== false;

/** One row of a `PartList`: an `Item`, the list item of the group around it. */
export function PartRow({
  leading,
  leadingVariant = "default",
  title,
  titleTrail,
  description,
  meta,
  trailing,
  trailingSlot,
  onClick,
  onBodyClick,
  getItems = NO_ITEMS,
  marked = false,
}: PartRowProps) {
  const descriptionId = useId();
  const rowRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!marked) return;
    rowRef.current?.scrollIntoView?.({ block: "center" });
    buttonRef.current?.focus({ preventScroll: true });
  }, [marked]);
  const hasDescription = shown(description);
  return (
    <ThingMenu
      getItems={getItems}
      render={
        <Item
          ref={rowRef}
          size="sm"
          onClick={onBodyClick}
          {...(marked ? { "data-marked": "" } : {})}
          className={cn(marked && "bg-accent", onBodyClick !== undefined && "cursor-pointer")}
        />
      }
    >
      {shown(leading) && <ItemMedia variant={leadingVariant}>{leading}</ItemMedia>}
      {/* A name alone needs less room: on a phone its action then stays beside it. */}
      <ItemContent className={hasDescription || shown(meta) ? "basis-48" : "basis-24"}>
        <ItemTitle className="flex-wrap gap-x-2 gap-y-1">
          {onClick !== undefined ? (
            <Button
              ref={buttonRef}
              variant="link"
              onClick={onClick}
              className="h-auto max-w-full p-0 text-start whitespace-normal text-foreground"
              {...(hasDescription ? { "aria-describedby": descriptionId } : {})}
            >
              <span className="min-w-0 wrap-break-word">{title}</span>
            </Button>
          ) : (
            <span className="min-w-0 wrap-break-word">{title}</span>
          )}
          {shown(titleTrail) && titleTrail}
        </ItemTitle>
        {hasDescription && (
          <ItemDescription id={descriptionId} className="line-clamp-1 wrap-anywhere">
            {typeof description === "string" ? <span>{description}</span> : description}
          </ItemDescription>
        )}
      </ItemContent>
      {(shown(meta) || shown(trailing)) && (
        <ItemActions className="ms-auto flex-wrap justify-end">
          {shown(meta) && <span className="font-mono text-xs text-muted-foreground">{meta}</span>}
          {trailingSlot === undefined ? (
            trailing
          ) : (
            <span className={cn("flex items-center justify-end gap-2", trailingSlot)}>
              {trailing}
            </span>
          )}
        </ItemActions>
      )}
    </ThingMenu>
  );
}

/**
 * What a list says when it has nothing: the kit's `Empty`, its title, and (when there is one)
 * what to do next.
 */
export function ListEmpty({
  icon: Icon,
  description,
  action,
  children,
}: {
  icon?: ComponentType<{ className?: string; "aria-hidden"?: boolean }> | undefined;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <InsetGroupContent>
      <Empty className="flex-none">
        <EmptyHeader>
          {Icon !== undefined && (
            <EmptyMedia variant="icon">
              <Icon aria-hidden />
            </EmptyMedia>
          )}
          <EmptyTitle>{children}</EmptyTitle>
          {shown(description) && <EmptyDescription>{description}</EmptyDescription>}
        </EmptyHeader>
        {shown(action) && action}
      </Empty>
    </InsetGroupContent>
  );
}

/** Rows in a card, ruled between, named for assistive technology. */
export function PartGroup({ label, children }: { label: string; children: ReactNode }) {
  const rows = Children.toArray(children);
  return (
    <InsetGroupContent>
      <ItemGroup aria-label={label}>
        {rows.map((row, i) => (
          <Fragment key={(row as { key?: string | null }).key ?? i}>
            {i > 0 && <ItemSeparator />}
            {row}
          </Fragment>
        ))}
      </ItemGroup>
    </InsetGroupContent>
  );
}

/**
 * A sub-page's list: skeleton rows while `loading`, the `empty` state when there is no row, else
 * the rows in a `PartGroup`.
 */
export function PartList({
  label,
  loading = false,
  empty,
  children,
}: {
  label: string;
  loading?: boolean;
  /** The empty state: a `ListEmpty`, or its title alone. */
  empty?: ReactNode;
  children: ReactNode;
}) {
  if (loading) return <Loading rows={4} />;
  if (empty !== undefined && Children.toArray(children).length === 0) {
    return typeof empty === "string" ? <ListEmpty>{empty}</ListEmpty> : <>{empty}</>;
  }
  return <PartGroup label={label}>{children}</PartGroup>;
}

/**
 * A section that folds under its head: the kit's `Fold` drawn as a `<section>`, its trigger the
 * title and a count, the content under it.
 */
export function FoldSection({
  title,
  meta,
  open,
  onOpenChange,
  children,
}: {
  title: string;
  meta?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Fold
      open={open}
      onOpenChange={onOpenChange}
      render={<section aria-label={title} className="flex flex-col gap-2" />}
    >
      {/* The chevron stands under the first letter of the cards' headings, as Settings' folds do. */}
      <FoldTrigger className="ms-2.5 self-start">
        <span>{title}</span>
        {meta !== undefined && meta !== null && (
          <Badge variant="secondary" className="font-normal">
            {meta}
          </Badge>
        )}
      </FoldTrigger>
      <FoldContent keepMounted>{children}</FoldContent>
    </Fold>
  );
}

/** A status's weight: colour only where the status needs the person (DESIGN.md, Status). */
export type StatusTone = "success" | "warning" | "destructive";

const TONE_STATUS = { success: "success", warning: "warning", destructive: "error" } as const;

/** A state as the kit's `Status` (its icon and word), with what it means on hover. */
export function StatusWord({
  tone,
  label,
  hint,
}: {
  tone?: StatusTone | undefined;
  label: string;
  hint?: string | undefined;
}) {
  const mark = (
    <Status
      status={tone === undefined ? "idle" : TONE_STATUS[tone]}
      className="shrink-0 text-xs font-normal"
    >
      {label}
    </Status>
  );
  return hint !== undefined ? <Tip label={hint}>{mark}</Tip> : mark;
}

/** A short tag after a row's title (a hook point, "Missing"). */
export function RowTag({
  children,
  variant = "secondary",
  hint,
}: {
  children: string;
  variant?: "secondary" | "warning" | "outline";
  hint?: string;
}) {
  const badge = <Badge variant={variant}>{children}</Badge>;
  return hint !== undefined ? <Tip label={hint}>{badge}</Tip> : badge;
}

/**
 * The plugin a part came from, after the part's name: the plugin's icon and name. A press shows
 * that plugin's row on the Plugins sub-page.
 */
export function SourceMark({ source, onShow }: { source: PartSource; onShow: () => void }) {
  const { title } = source;
  const label = S.agentPlugins.partSource(title);
  return (
    <Tip label={label}>
      <Button
        variant="secondary"
        size="xs"
        aria-label={label}
        onClick={onShow}
        className="font-normal"
      >
        <PluginIcon plugin={source.plugin} size={14} />
        {title}
      </Button>
    </Tip>
  );
}

/** The menu of a part an Agent carries: export it as a file, or uninstall it, which asks first. */
export function partMenu(acts: {
  onExport: { label: string; run: () => void };
  onUninstall: () => void;
}): RowActionItem[] {
  return [
    {
      id: "export",
      label: acts.onExport.label,
      icon: <DownloadIcon aria-hidden />,
      group: "copy",
      hotkey: MENU_KEY.download,
      onSelect: acts.onExport.run,
    },
    deleteEntry(acts.onUninstall, S.skills.uninstall),
  ];
}

/** The "…" of a `PartRow` that has a menu, named for the row (`More chart`). */
export function RowMenu({ name, disabled = false }: { name: string; disabled?: boolean }) {
  return <ThingMenuButton label={`${S.workbenches.more} ${name}`} disabled={disabled} />;
}
