/** What the market draws around its groups: its search, its header's actions, its notes. */
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import {
  CheckIcon,
  DownloadIcon,
  HandIcon,
  PackageIcon,
  SearchXIcon,
  TriangleAlertIcon,
  UploadIcon,
} from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  Item,
  ItemContent,
  ItemMedia,
  PageHeaderActions,
  PageHeaderMore,
  SearchInput,
  Skeleton,
  Toggle,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** The search box: its letters appear at once, the list follows when there is time. */
export function MarketSearch({
  value,
  placeholder,
  onCommit,
}: {
  value: string;
  placeholder: string;
  onCommit: (next: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  const [isPending, startSearchTransition] = useTransition();
  if (value !== prevValue) {
    setPrevValue(value);
    if (!isPending) setDraft(value);
  }
  return (
    <SearchInput
      size="sm"
      className="min-w-0 flex-1 sm:basis-56"
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onValueChange={(next) => {
        setDraft(next);
        startSearchTransition(() => onCommit(next));
      }}
    />
  );
}

/** The compatibility filter, shown only while it hides something or is off. */
export function CompatibilityFilter({
  on,
  hidden,
  onToggle,
}: {
  on: boolean;
  /** How many plugins this build cannot run. */
  hidden: number;
  onToggle: () => void;
}) {
  if (on && hidden === 0) return null;
  return (
    <Toggle
      size="sm"
      variant="outline"
      pressed={on}
      data-testid="compatibility-filter-toggle"
      onPressedChange={onToggle}
    >
      {on ? S.plugins.compatibleOnly : S.plugins.allVersions}
      {on && (
        <Badge variant="secondary" className="tabular-nums">
          {hidden}
        </Badge>
      )}
    </Toggle>
  );
}

/** The page header's actions, an administrator's; a member, who installs nothing here, sees none. */
export function PluginsHeaderActions({
  isAdmin,
  machinePicker,
  batch,
  waiting,
  onOpenSources,
  onOpenRequests,
  onImport,
}: {
  isAdmin: boolean;
  /** Null when there is no other machine to pick. */
  machinePicker: ReactNode;
  /** Batch download's switch; null when nothing could be downloaded. */
  batch: { on: boolean; onToggle: () => void } | null;
  /** How many module requests wait for a decision. */
  waiting: number;
  onOpenSources: () => void;
  onOpenRequests: () => void;
  onImport: () => void;
}) {
  if (!isAdmin) return null;
  return (
    <PageHeaderActions>
      {waiting > 0 && (
        <Button size="sm" variant="ghost" onClick={onOpenRequests}>
          <HandIcon />
          {S.plugins.moduleRequestsNotice(waiting)}
        </Button>
      )}
      {machinePicker}
      <Button size="sm" variant="outline" onClick={onImport}>
        <UploadIcon />
        {S.plugins.importPlugin}
      </Button>
      <PageHeaderMore>
        <Button size="sm" variant="outline" onClick={onOpenSources}>
          <PackageIcon />
          {S.settings.pluginsTitle}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onOpenRequests}
          {...(waiting > 0
            ? { "aria-label": S.settings.moduleRequests.waitingCount(waiting) }
            : {})}
        >
          <HandIcon />
          {S.settings.moduleRequests.title}
          {waiting > 0 && (
            <Badge variant="secondary" className="ms-auto tabular-nums">
              {waiting > 99 ? "99+" : waiting}
            </Badge>
          )}
        </Button>
        {batch !== null && (
          <Button
            size="sm"
            variant="outline"
            data-testid="batch-download-toggle"
            aria-pressed={batch.on}
            onClick={batch.onToggle}
          >
            <DownloadIcon />
            {S.plugins.installModel.batch.selectMode}
            {batch.on && <CheckIcon className="ms-auto" />}
          </Button>
        )}
      </PageHeaderMore>
    </PageHeaderActions>
  );
}

interface NoteAction {
  label: string;
  onClick: () => void;
}

/** A notice over the market: its sentence, and an action when it has one. */
export function PageNotice({ children, action }: { children: ReactNode; action?: NoteAction }) {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle className="font-normal">{children}</AlertTitle>
      {action !== undefined && (
        <AlertAction>
          <Button size="sm" variant="outline" onClick={action.onClick}>
            {action.label}
          </Button>
        </AlertAction>
      )}
    </Alert>
  );
}

/** A result set that came back empty: why, and the way to widen it when there is one. */
export function NoResults({
  text,
  action,
  more,
}: {
  text: string;
  action?: NoteAction;
  /** What stands behind the reason, under the action. */
  more?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon />
        </EmptyMedia>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      {action !== undefined && (
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={action.onClick}>
            {action.label}
          </Button>
          {more}
        </EmptyContent>
      )}
    </Empty>
  );
}

/** A row's placeholder while the market is first read. */
export function MarketRowSkeleton() {
  return (
    <Item aria-hidden>
      <ItemMedia>
        <Skeleton className="size-9" />
      </ItemMedia>
      <ItemContent>
        <Skeleton className="h-4 w-1/4" />
        <Skeleton className="h-3 w-3/5" />
      </ItemContent>
    </Item>
  );
}

/** The search and the tabs over the list. Its hairline shows only while content is under it. */
export function MarketFilterBar({ children }: { children: ReactNode }) {
  const sentinel = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const el = sentinel.current;
    if (el === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(entry !== undefined && !entry.isIntersecting),
      { root: el.closest('[data-slot="page-frame"]'), threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      {/* Where the bar's top edge rests: once it scrolls out, the bar below is stuck. On a phone,
          where the bar scrolls away with the page, it stays in view instead. */}
      <div ref={sentinel} aria-hidden className="-mb-6 h-px max-sm:sticky max-sm:top-0" />
      <div
        data-testid="plugins-filter-bar"
        // Over a wallpaper: clear at rest; stuck, it paints the page colour and the image again.
        data-sticky-head=""
        data-stuck={stuck ? "" : undefined}
        data-wallpaper-surface={stuck ? undefined : "canvas"}
        className={cn(
          // A phone keeps the bar in the flow: stuck, its three lines would take a sixth of the screen.
          "z-sticky -mx-1 -mt-2 flex flex-col gap-3 border-b border-transparent bg-background px-1 pt-2 sm:sticky sm:top-0",
          stuck && "sm:border-border sm:pb-2",
        )}
      >
        {children}
      </div>
    </>
  );
}

/**
 * The body of a server module's confirm — an install, a removal, or a shipped module's enable or
 * disable for this Project: what it does to the server, naming the plugin (the compact confirm
 * card renders no title), then — in small, quiet type, not a warning box — what it costs the runs
 * in progress.
 */
export function ModuleApplyBody({
  mode,
  name,
}: {
  mode: "install" | "remove" | "enable" | "disable";
  name: string;
}) {
  const words = S.plugins.installModel;
  return (
    <div className="space-y-2 text-sm">
      <p>
        {mode === "install"
          ? S.plugins.applyConfirmInstallBody(name)
          : mode === "remove"
            ? S.plugins.applyConfirmRemoveBody(name)
            : mode === "enable"
              ? words.enableBody(name)
              : words.disableBody(name)}
      </p>
      <p className="text-xs text-muted-foreground">
        {S.plugins.applyConfirmWarning(mode === "install" || mode === "enable")}
      </p>
    </div>
  );
}
