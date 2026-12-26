/**
 * The settings pages' shared pieces, in the kit's own parts (the kit site's "Settings dialog with a
 * fixed save row" block and its Forms pattern):
 *
 * - `PagedDialog`: a Dialog whose nav rail switches pages; the page heading (with its "?") stays
 *   put, the page scrolls in its own region, and a page with a typed form puts Reset and Save in
 *   the fixed row under it (`SettingsSection`'s `actions`).
 * - `SettingsGroup`: a titled part of a page, the kit Section (title, "?" and action over a rule).
 *   It is the one section heading on every settings page; an untitled run of rows needs none.
 * - `SettingRow`: one setting with one control: the label (and its line) at the start, the
 *   control at the content's end edge. `SwitchField` is that row with a Switch. A full-width
 *   input or a group of controls is a vertical Field instead.
 * - `ConfirmDialog`: the kit AlertDialog every consequential action goes through; the action runs
 *   only from its `onConfirm`.
 * - `ChoiceSelect`, `IconAction`: a kit Select over labelled choices, an icon Button with its name
 *   as its tooltip.
 *
 * Everything else a page needs it composes from the kit directly: FieldGroup for a run of rows,
 * Field / FieldLabel (with `info` for the "?") / FieldDescription / FieldError for a stacked
 * field. An instant control commits on the spot and draws no Save; a typed form saves explicitly.
 * Field controls are the kit's default size, and so is any button or select that shares a row or a
 * form column with them (Choose file beside two selects, Add under a list of inputs). The small
 * size is for a row's own action inside a list (Remove on a member) and the fixed action row.
 */
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import {
  ControlIcon,
  S,
  hasNativeResizeObserver,
  hasEscLayers,
} from "@prismshadow/penguin-web/internal";
import { fadeIn, fadeOut, observeFillFade, warmSwapTokens } from "./lib/swap-fade";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldLabel,
  Fold,
  FoldContent,
  FoldTrigger,
  InfoPopover,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupFooter,
  InsetGroupFootnote,
  InsetGroupHeader,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemNext,
  ItemTitle,
  KeepRoom,
  type KindColor,
  Progress,
  ProgressLabel,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SidebarMenuButton,
  Spinner,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
  Skeleton,
  cn,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  AppWindowIcon,
  ArchiveIcon,
  BellIcon,
  BroomIcon,
  BuildingIcon,
  CloudUploadIcon,
  CodeIcon,
  CpuIcon,
  DatabaseIcon,
  GaugeIcon,
  GlobeIcon,
  HandIcon,
  HardDriveIcon,
  HistoryIcon,
  InfoIcon,
  KeyboardIcon,
  LaptopIcon,
  MessageCircleIcon,
  MessagesSquareIcon,
  PackageIcon,
  PaletteIcon,
  PlugIcon,
  PuzzleIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  SlidersIcon,
  TerminalIcon,
  UserIcon,
  UserRoundIcon,
  UsersIcon,
} from "kubai-icons-react";
import * as Line from "kubai-icons-react/line";

// ---------------------------------------------------------------------------------------------
// Page icons

/**
 * A page's drawings: Kubai's colour style in its accent (the page's large icon, the search
 * results) and the line drawing of the same name (the sidebar's row, in the row's ink).
 */
export interface PageIcon {
  icon: KubaiIconComponent;
  line: KubaiIconComponent;
  color: string;
}

const page = (icon: KubaiIconComponent, line: KubaiIconComponent, color: string): PageIcon => ({
  icon,
  line,
  color,
});

/**
 * The drawings, by the names pages give them: the host's own pages by their key, a contributed
 * page by the registry name its data carries (`hardDrive`, `globe`…), and the Project settings
 * tabs by theirs. A name this map lacks gets the plain app window.
 */
// ui-allow fixed-color: each page's own accent, which tells it from its neighbours in any theme
export const PAGE_ICONS: Readonly<Record<string, PageIcon>> = {
  // Settings: personal
  profile: page(UserRoundIcon, Line.UserRoundIcon, "#3B82F6"),
  general: page(SettingsIcon, Line.SettingsIcon, "#64748B"),
  appearance: page(PaletteIcon, Line.PaletteIcon, "#EC4899"),
  shortcuts: page(KeyboardIcon, Line.KeyboardIcon, "#6366F1"),
  archived: page(ArchiveIcon, Line.ArchiveIcon, "#F59E0B"),
  "theme-packs": page(PackageIcon, Line.PackageIcon, "#EC4899"),
  account: page(UserIcon, Line.UserIcon, "#F59E0B"),
  // Settings: server
  proxy: page(GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  uploads: page(CloudUploadIcon, Line.CloudUploadIcon, "#3B82F6"),
  resourceLimits: page(TerminalIcon, Line.TerminalIcon, "#64748B"),
  company: page(BuildingIcon, Line.BuildingIcon, "#0EA5E9"),
  agentApi: page(CodeIcon, Line.CodeIcon, "#8B5CF6"),
  plugins: page(PuzzleIcon, Line.PuzzleIcon, "#F59E0B"),
  pluginSources: page(PackageIcon, Line.PackageIcon, "#F59E0B"),
  moduleRequests: page(HandIcon, Line.HandIcon, "#F97316"),
  sandbox: page(ShieldIcon, Line.ShieldIcon, "#22C55E"),
  users: page(UsersIcon, Line.UsersIcon, "#8B5CF6"),
  // Settings categories (the route's sidebar) not named above
  usage: page(GaugeIcon, Line.GaugeIcon, "#0EA5E9"),
  conversations: page(ArchiveIcon, Line.ArchiveIcon, "#F97316"),
  notifications: page(BellIcon, Line.BellIcon, "#EF4444"),
  keyboard: page(KeyboardIcon, Line.KeyboardIcon, "#6366F1"),
  device: page(LaptopIcon, Line.LaptopIcon, "#64748B"),
  network: page(GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  backup: page(DatabaseIcon, Line.DatabaseIcon, "#3B82F6"),
  developer: page(CodeIcon, Line.CodeIcon, "#06B6D4"),
  about: page(InfoIcon, Line.InfoIcon, "#64748B"),
  // The eight pages (settings-map.ts) not named above
  chat: page(MessageCircleIcon, Line.MessageCircleIcon, "#0EA5E9"),
  access: page(ShieldIcon, Line.ShieldIcon, "#22C55E"),
  storage: page(HardDriveIcon, Line.HardDriveIcon, "#F97316"),
  server: page(GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  // Registry names a contributed page may carry
  hardDrive: page(HardDriveIcon, Line.HardDriveIcon, "#64748B"),
  globe: page(GlobeIcon, Line.GlobeIcon, "#14B8A6"),
  appWindow: page(AppWindowIcon, Line.AppWindowIcon, "#6366F1"),
  plug: page(PlugIcon, Line.PlugIcon, "#22C55E"),
  gear: page(SettingsIcon, Line.SettingsIcon, "#64748B"),
  puzzle: page(PuzzleIcon, Line.PuzzleIcon, "#F59E0B"),
  broom: page(BroomIcon, Line.BroomSparklesIcon, "#14B8A6"),
  history: page(HistoryIcon, Line.HistoryIcon, "#6366F1"),
  messages: page(MessagesSquareIcon, Line.MessagesSquareIcon, "#0EA5E9"),
  // Project settings
  members: page(UsersIcon, Line.UsersIcon, "#8B5CF6"),
  defaults: page(SlidersIcon, Line.SlidersIcon, "#6366F1"),
  security: page(ShieldCheckIcon, Line.ShieldCheckIcon, "#22C55E"),
  multimodal: page(CpuIcon, Line.CpuIcon, "#22C55E"),
};

const FALLBACK_ICON: PageIcon = page(AppWindowIcon, Line.AppWindowIcon, "#64748B");

/** The drawings a page key or a registry name stands for. */
export function pageIcon(name: string | undefined): PageIcon {
  return (
    (name !== undefined && Object.hasOwn(PAGE_ICONS, name) && PAGE_ICONS[name]) || FALLBACK_ICON
  );
}

/**
 * A page's icon: its colour drawing in its accent (a search result, a sub-page's mark), or with
 * `line` its line drawing in the text's colour (a sidebar row, where the current row's soft fill
 * keeps that ink: DESIGN.md §Focus and state).
 */
export function PageIconMark({
  name,
  box = 16,
  line = false,
}: {
  name: string | undefined;
  box?: number;
  line?: boolean;
}) {
  const { icon: Icon, line: LineIcon, color } = pageIcon(name);
  if (line) return <ControlIcon icon={LineIcon} box={box} />;
  // No Kubai hover motion (ML6): its tween runs outside the kit's motion tokens. The row's own
  // fill fades on effects.fast instead.
  return (
    <Icon
      aria-hidden
      size={box}
      color={color}
      style={{ width: box, height: box, flexShrink: 0 }}
      trigger="none"
    />
  );
}

/** Kubai's own tween, one way: its length and its curve (kubai-icons' motion.js). */
const ENTRY_TWEEN = { duration: 460, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
/** That length plus the pause at its far end before it plays back, as the package's own tap does. */
const ENTRY_MOTION_MS = 700;

const reducedMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The entry (a history entry's key) whose page icon last played, so a remount does not replay it. */
let playedFor: string | null = null;

/**
 * A page's large icon, at the top of its page, in its accent: it plays Kubai's motion once when
 * the page is entered (`entry`, the history entry's key: switching category, coming back to it),
 * forward and back to rest, and never loops. A re-render, a theme change or a remount for the same
 * entry (a language switch) plays nothing, and under reduced motion it stays still. This one
 * moment is the owner's call (2026-12-22): every other Kubai icon in the app stays still (ML6).
 */
export function PageIconHero({
  name,
  entry,
  box = 40,
}: {
  name: string | undefined;
  entry: string;
  box?: number;
}) {
  const { icon: Icon, color } = pageIcon(name);
  const [hover, setHover] = useState(false);
  useEffect(() => {
    if (playedFor === entry) return;
    if (reducedMotion()) {
      playedFor = entry;
      return;
    }
    let back = 0;
    // A frame after mount, so the drawing is attached before it is asked to move.
    const start = requestAnimationFrame(() => {
      playedFor = entry;
      setHover(true);
      back = window.setTimeout(() => setHover(false), ENTRY_MOTION_MS);
    });
    return () => {
      cancelAnimationFrame(start);
      clearTimeout(back);
      setHover(false);
    };
  }, [entry]);
  return (
    <Icon
      aria-hidden
      size={box}
      color={color}
      hover={hover}
      data-entry-motion={hover ? "" : undefined}
      style={{ width: box, height: box, flexShrink: 0 }}
      trigger="none"
    />
  );
}

/**
 * A page's large icon that has no parts to play (a plugin's own picture): it comes in as a whole,
 * growing and fading in at the length and on the curve of the drawings above, by their rules: once
 * for an entry, and still under reduced motion.
 */
export function PageIconEntrance({ entry, children }: { entry: string; children: ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null || playedFor === entry) return;
    playedFor = entry;
    if (reducedMotion() || typeof el.animate !== "function") return;
    const motion = el.animate(
      { opacity: [0, 1], transform: ["scale(0.8)", "scale(1)"] },
      ENTRY_TWEEN,
    );
    return () => {
      // Taken away before it was seen (React's strict mount): the next mount plays it.
      if (motion.playState === "running") playedFor = null;
      motion.cancel();
    };
  }, [entry]);
  return (
    <span ref={box} className="flex shrink-0">
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------------------------
// Rows

/**
 * A titled part of a settings page: the kit Section, its title an `h3` (the page's own title is
 * the dialog's `h2`) with the "?" after it and an action at the rule's end.
 */
export function SettingsGroup({
  title,
  info,
  infoSubject,
  action,
  className,
  children,
}: {
  title: ReactNode;
  /** What the group is, behind a "?" after its title. */
  info?: ReactNode;
  /** The "?"'s subject when the title is not plain text. */
  infoSubject?: string;
  /** A control at the rule's end (Run, Import…). */
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const subject = infoSubject ?? (typeof title === "string" ? title : undefined);
  return (
    <Section data-slot="settings-group" className={className}>
      <SectionHeader>
        <SectionTitle render={<h3 />} className="gap-1">
          {title}
          {info !== undefined && info !== null && info !== false && (
            <InfoPopover {...(subject !== undefined ? { subject } : {})}>{info}</InfoPopover>
          )}
        </SectionTitle>
        {action !== undefined && action !== null && action !== false && (
          <SectionAction className="gap-2">{action}</SectionAction>
        )}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/**
 * One setting with one control: the label (with the "?" when `info` is given) and the line under
 * it at the start, the control at the content's end edge, so every control on a page ends on one
 * line. The row decides by the width of the field group it sits in (the kit Field's responsive
 * orientation, a container query at 28rem), not by the viewport: narrower than that it stacks,
 * the label block on top and the control under it at the start edge, a select taking the full
 * width and a segmented control or swatches keeping their own. An `inline` row (a switch, a
 * single small button) stays on one line at every width.
 */
export function SettingRow({
  label,
  labelId,
  htmlFor,
  info,
  description,
  error,
  disabled,
  inline = false,
  children,
}: {
  label: ReactNode;
  /** The label's id, for a control named by `aria-labelledby` (a segmented control, swatches). */
  labelId?: string;
  /** The control's id, for one a `<label>` can point at (a select, an input). */
  htmlFor?: string;
  info?: ReactNode;
  /** A line that stays on screen: a consequence, a state or the format the value takes. */
  description?: ReactNode;
  /** What is wrong with the value, in the destructive ink under the label. */
  error?: ReactNode;
  disabled?: boolean | undefined;
  /** The control is small enough to share the label's line at any width (a Switch, one button). */
  inline?: boolean;
  children: ReactNode;
}) {
  const shown = (node: ReactNode) => node !== undefined && node !== null && node !== false;
  return (
    <Field
      orientation={inline ? "horizontal" : "responsive"}
      className={cn(
        "gap-x-4",
        inline ? "flex-wrap" : "@md/field-group:flex-wrap @md/field-group:gap-y-2",
      )}
      data-disabled={disabled || undefined}
      data-invalid={shown(error) || undefined}
    >
      <FieldContent className="min-w-32">
        <FieldLabel
          {...(labelId !== undefined ? { id: labelId } : {})}
          {...(htmlFor !== undefined ? { htmlFor } : {})}
          info={info}
        >
          {label}
        </FieldLabel>
        {shown(description) && <FieldDescription>{description}</FieldDescription>}
        {shown(error) && <FieldError>{error}</FieldError>}
      </FieldContent>
      <div
        data-slot="setting-control"
        className={cn(
          "flex max-w-full min-w-0 items-center gap-2",
          inline
            ? "ms-auto justify-end"
            : // Stacked: from the start edge. Side by side: at the end edge.
              "flex-wrap justify-start @md/field-group:ms-auto @md/field-group:justify-end",
        )}
      >
        {children}
      </div>
    </Field>
  );
}

/**
 * An on/off setting: its label (with the "?" when `info` is given) and the line under it on the
 * start side, the Switch on the end side. The switch commits when flipped.
 */
export function SwitchField({
  id,
  label,
  description,
  info,
  checked,
  onChange,
  disabled,
}: {
  /** The switch's id, which the label points at; generated when omitted. */
  id?: string;
  label: string;
  /**
   * A line that stays on screen: on a settings page what the switch changes, elsewhere only why it is
   * held, what it uses now or a caution. Never the state the switch already shows.
   */
  description?: ReactNode;
  /** What the setting means, behind a "?" after the label. */
  info?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const fallbackId = useId();
  const switchId = id ?? fallbackId;
  return (
    <SettingRow
      inline
      label={label}
      htmlFor={switchId}
      info={info}
      description={description}
      disabled={disabled}
    >
      <Switch
        id={switchId}
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        disabled={disabled}
        aria-label={label}
      />
    </SettingRow>
  );
}

// ---------------------------------------------------------------------------------------------
// The page frame and the dialog's fixed action row

interface ActionsSlotStore {
  get: () => HTMLElement | null;
  set: (el: HTMLElement | null) => void;
  subscribe: (fn: () => void) => () => void;
}
const NOOP_SUB = () => () => {};
const NULL_SNAP = () => null;

/** Where a page's actions go: the paged dialog's fixed row, while one is mounted. */
const ActionsSlot = createContext<ActionsSlotStore | null>(null);

/**
 * A settings page's body and, for a page that saves explicitly, its actions (Reset, Save…).
 * Inside a PagedDialog the actions sit in the fixed row under the page, so Save stays in reach
 * however long the page; elsewhere they end the page. A page that applies on the spot passes
 * none, and no row is drawn.
 */
export function SettingsSection({
  actions,
  children,
  className,
}: {
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const store = useContext(ActionsSlot);
  const active = actions !== undefined && store !== null;
  const slot = useSyncExternalStore(
    active ? store.subscribe : NOOP_SUB,
    active ? store.get : NULL_SNAP,
    NULL_SNAP,
  );
  const row =
    actions === undefined ? null : (
      <div data-slot="settings-actions" className="flex flex-wrap items-center justify-end gap-2">
        {actions}
      </div>
    );
  return (
    <section className={cn("flex flex-col gap-10", className)}>
      {children}
      {row !== null &&
        (slot !== null ? createPortal(row, slot) : <div className="border-t pt-4">{row}</div>)}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Confirmation

/** An action long enough to be counted, and stopped. */
export interface ConfirmProgress {
  done: number;
  total: number;
  /** Stop was pressed; the last request is still on its way. */
  stopping: boolean;
  /** How far it is, in words. */
  label: string;
  stopLabel: string;
  onStop: () => void;
}

/**
 * Asks before a consequential action, and runs it only from its confirm button (`onConfirm`).
 * Cancel, Esc and a press outside all go to `onClose`; while `busy`, the confirm waits with a
 * spinner and nothing closes the dialog.
 */
export function ConfirmDialog({
  open,
  title,
  onClose,
  onConfirm,
  confirmLabel,
  cancelLabel,
  confirmDisabled = false,
  tone = "danger",
  busy = false,
  progress,
  className,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  confirmLabel: string;
  cancelLabel: string;
  confirmDisabled?: boolean;
  /** `danger` for what cannot be undone, `default` for a consequential but reversible step. */
  tone?: "danger" | "default";
  busy?: boolean;
  /** While it runs in parts: how far it is, in the sentence's place, and Stop in Cancel's. */
  progress?: ConfirmProgress | undefined;
  className?: string;
  /** The body: a sentence (the description), or the lines and controls the answer depends on. */
  children?: ReactNode;
}) {
  // Mount AlertDialog lazily on first open and unmount after its closing transition completes,
  // avoiding idle Base UI AlertDialog roots in settings sections (e.g. Appearance / ThemePacks).
  const [mounted, setMounted] = useState(open);
  const openRef = useRef(open);
  openRef.current = open;
  const [heldProgress, setHeldProgress] = useState(progress);
  if (open && heldProgress !== progress) setHeldProgress(progress);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  const sentence = typeof children === "string";
  // It closes on the count it had.
  const run = open ? progress : heldProgress;
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      onOpenChangeComplete={(next) => {
        if (!next && !openRef.current) setMounted(false);
      }}
    >
      <AlertDialogContent className={className}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {/* The count takes the sentence's place at its height: the buttons stay where they were. */}
          {sentence && children !== "" && run === undefined && (
            <AlertDialogDescription>{children}</AlertDialogDescription>
          )}
          {sentence && children !== "" && run !== undefined && (
            <KeepRoom
              render={<div />}
              className="items-center"
              room={<AlertDialogDescription>{children}</AlertDialogDescription>}
            >
              <Progress value={run.done} max={run.total}>
                <ProgressLabel className="font-normal tabular-nums">{run.label}</ProgressLabel>
              </Progress>
            </KeepRoom>
          )}
        </AlertDialogHeader>
        {!sentence && children !== undefined && children !== null && (
          <div className="flex flex-col gap-3 text-sm text-pretty text-muted-foreground">
            {children}
          </div>
        )}
        <AlertDialogFooter>
          {run === undefined ? (
            <AlertDialogCancel disabled={busy}>{cancelLabel}</AlertDialogCancel>
          ) : (
            <Button
              variant="outline"
              disabled={run.stopping}
              focusableWhenDisabled
              onClick={run.onStop}
            >
              {run.stopLabel}
            </Button>
          )}
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            disabled={confirmDisabled || busy}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------------------------------------
// The paged dialog

export interface PagedDialogItem<K extends string> {
  key: K;
  label: string;
  /** The rail's drawing: a page key or registry name for {@link PageIconMark}, or a node of the caller's. */
  icon?: string | ReactNode;
  /** What the page is, behind the "?" beside the page heading. */
  info?: ReactNode;
  /** The heading's content when it says more than the label (a plugin page's icon and version). */
  heading?: ReactNode;
  /**
   * The first line of the phone's About fold, where the heading is not drawn: what the heading
   * says besides the label (a plugin page's version).
   */
  aboutMeta?: string;
  /** The row's trailing count of what waits on the page. */
  badge?: ReactNode;
  /** The row's accessible name when the badge adds to the label. */
  ariaLabel?: string;
}

export interface PagedDialogGroup<K extends string> {
  key: string;
  /** Rail heading; drawn only when the dialog has more than one group. */
  label?: string;
  items: ReadonlyArray<PagedDialogItem<K>>;
}

/**
 * The settings dialog (the kit's Settings dialog block): the nav rail of pages, the page heading,
 * the page in its own scrolling region, and the fixed action row a typed form fills. At phone
 * width the rail is a scrolling strip above the page, faded at whichever edge it can scroll
 * toward; its group headings drop, and so does the page heading the selected tab already says
 * (the heading's "?" becomes a fold at the top of the page, named by `aboutLabel`). The caller owns
 * which pages exist and which is active; `onClose` is every way out (Esc, the ×, a press outside),
 * so a caller with forms passes its guarded close.
 */
export function PagedDialog<K extends string>({
  open,
  onClose,
  title,
  groups,
  active,
  onSelect,
  aboutLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** The dialog's name; the visible heading is the active page's. */
  title: string;
  /** Names the fold that holds a page's explanation at phone width ("About Proxy options"). */
  aboutLabel?: (page: string) => string;
  groups: ReadonlyArray<PagedDialogGroup<K>>;
  active: K;
  onSelect: (key: K) => void;
  children: ReactNode;
}) {
  const showGroupHeadings = groups.length > 1;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const activeRef = useRef(active);
  activeRef.current = active;
  const handleSelectRail = useCallback((key: K) => {
    if (key === activeRef.current) return;
    onSelectRef.current(key);
  }, []);
  const railRef = useRef<HTMLElement | null>(null);
  const railCleanupRef = useRef<(() => void) | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const contentRef = useRef<HTMLDivElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const actionsRowRef = useRef<HTMLElement | null>(null);
  const fillFadeCleanupRef = useRef<(() => void) | null>(null);
  const actionsStoreRef = useRef<ActionsSlotStore | null>(null);
  if (actionsStoreRef.current === null) {
    let current: HTMLElement | null = null;
    const listeners = new Set<() => void>();
    actionsStoreRef.current = {
      get: () => current,
      set: (el) => {
        if (el === current) return;
        current = el;
        for (const fn of listeners) fn();
      },
      subscribe: (fn) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    };
  }
  const actionsStore = actionsStoreRef.current;
  const setActionsRow = useCallback(
    (el: HTMLElement | null) => {
      if (el === actionsRowRef.current) return;
      fillFadeCleanupRef.current?.();
      fillFadeCleanupRef.current = null;
      actionsRowRef.current = el;
      actionsStore.set(el);
      if (el) fillFadeCleanupRef.current = observeFillFade(el);
    },
    [actionsStore],
  );
  useEffect(
    () => () => {
      fillFadeCleanupRef.current?.();
      fillFadeCleanupRef.current = null;
      railCleanupRef.current?.();
      railCleanupRef.current = null;
    },
    [],
  );
  useEffect(() => {
    if (!open || typeof requestAnimationFrame !== "function") return;
    const frame = requestAnimationFrame(warmSwapTokens);
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // DESIGN.md §Motion, presence: a page switch is a fade-through. The rail marks the new page at
  // once; the old page (its heading, body and action row) fades out on effects.fast and stays
  // drawn until it has, then the new page fades in where it was. Under reduced motion both fades
  // stay (they never move anything). While the dialog is closed, or once the old page has gone,
  // the page drawn is simply the active one.
  const shown = useRef<{ key: K; body: ReactNode }>({ key: active, body: children });
  const released = useRef<K | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  if (!open || shown.current.key === active || released.current === active) {
    shown.current = { key: active, body: children };
  }
  const page = shown.current.key;
  const targetKey = active;
  const switching = page !== targetKey;
  const leaving = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const actionsRow = actionsRowRef.current;
    if (!switching) {
      // The old page has gone (or the person came back to it mid-fade): end the held fades and
      // bring the page drawn now in from transparent.
      if (leaving.current.length === 0) return;
      for (const a of leaving.current) a.cancel();
      leaving.current = [];
      released.current = null;
      for (const el of [headingRef.current, paneRef.current, actionsRow]) if (el) fadeIn(el);
      return;
    }
    const fading = leaving.current;
    // Each fade starts from where the page is now, so a second switch mid-fade carries on.
    const next = [headingRef.current, paneRef.current, actionsRow].flatMap((el) => {
      const a = el ? fadeOut(el) : undefined;
      return a ? [a] : [];
    });
    for (const a of fading) a.cancel();
    leaving.current = next;
    let current = true;
    const release = () => {
      if (!current) return;
      released.current = targetKey;
      redraw();
    };
    if (next.length === 0) release();
    else void Promise.all(next.map((a) => a.finished)).then(release, () => {});
    return () => {
      current = false;
    };
  }, [switching, targetKey]);

  const pageItem = groups.flatMap((g) => g.items).find((item) => item.key === page);
  const pageLabel = pageItem?.label ?? title;

  // At phone width the rail is a strip: keep the active page's entry in the visible safe area.
  const revealRailRef = useRef<(() => void) | null>(null);
  const attachRail = useCallback((rail: HTMLElement | null) => {
    railCleanupRef.current?.();
    railCleanupRef.current = null;
    revealRailRef.current = null;
    railRef.current = rail;
    if (!rail || !openRef.current) return;
    let expectedLeft = 0;
    let userScrolled = false;
    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let cachedRem: number | null = null;
    const isStrip = () => {
      if (rail.scrollWidth > rail.clientWidth) return true;
      expectedLeft = rail.scrollLeft;
      userScrolled = false;
      return false;
    };
    const onScroll = () => {
      if (isStrip() && Math.abs(rail.scrollLeft - expectedLeft) > 1) userScrolled = true;
    };
    rail.addEventListener("scroll", onScroll, { passive: true });
    const ensureMutationObserver = () => {
      if (mutationObserver || typeof MutationObserver === "undefined") return;
      mutationObserver = new MutationObserver(() => {
        observeTargets();
        reveal();
      });
      mutationObserver.observe(rail, { childList: true, subtree: true });
    };
    const reveal = () => {
      if (!isStrip()) return;
      ensureMutationObserver();
      if (userScrolled) return;
      const selected = rail.querySelector<HTMLElement>('[aria-current="page"]');
      if (!selected) return;
      const strip = rail.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      if (cachedRem === null) {
        cachedRem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      }
      const fade = Math.min(2 * cachedRem, strip.width / 4);
      const safeLeft = strip.left + fade;
      const safeRight = strip.right - fade;
      if (tab.left < safeLeft || tab.right > safeRight) {
        rail.scrollLeft += (tab.left + tab.right - safeLeft - safeRight) / 2;
        expectedLeft = rail.scrollLeft;
      }
    };
    const observeTargets = () => {
      if (!resizeObserver) return;
      resizeObserver.observe(rail);
      const selected = rail.querySelector<HTMLElement>('[aria-current="page"]');
      if (selected) resizeObserver.observe(selected);
    };
    const hasNativeRO = hasNativeResizeObserver();
    let revealFrame = 0;
    const scheduleReveal = () => {
      if (!hasNativeRO) {
        reveal();
        return;
      }
      if (revealFrame) cancelAnimationFrame(revealFrame);
      revealFrame = requestAnimationFrame(() => {
        revealFrame = 0;
        if (rail.isConnected) reveal();
      });
    };
    revealRailRef.current = () => {
      userScrolled = false;
      scheduleReveal();
    };
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(reveal);
      observeTargets();
    }
    if (!hasNativeRO) reveal();
    railCleanupRef.current = () => {
      if (revealFrame) cancelAnimationFrame(revealFrame);
      rail.removeEventListener("scroll", onScroll);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, []);

  const setRail = useCallback(
    (rail: HTMLElement | null) => {
      if (rail === railRef.current) return;
      attachRail(rail);
    },
    [attachRail],
  );

  useLayoutEffect(() => {
    if (!open) {
      railCleanupRef.current?.();
      railCleanupRef.current = null;
      revealRailRef.current = null;
      return;
    }
    if (railRef.current && !railCleanupRef.current) {
      attachRail(railRef.current);
      return;
    }
    revealRailRef.current?.();
  }, [open, active, attachRail]);

  const focusWatchRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (!open) stopPageFocusWatch(focusWatchRef);
    return () => stopPageFocusWatch(focusWatchRef);
  }, [open]);

  // If a section swap unmounts the focused control (e.g. a lazy section replacing the fallback
  // page), focus drops to the dialog root or body; move it to the new page's first control
  // without touching focus that is already on the rail or any other control.
  const prevPageRef = useRef({ open, page });
  useLayoutEffect(() => {
    const prev = prevPageRef.current;
    prevPageRef.current = { open, page };
    if (!open || !prev.open || prev.page === page) return;
    const content = contentRef.current;
    if (!content) return;
    const focused = document.activeElement;
    if (focused === content || focused === document.body) {
      const target = resolvePageFocus(paneRef.current, focusWatchRef);
      if (target instanceof HTMLElement) target.focus();
    }
  }, [open, page]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // An Escape pressed in a layer above this dialog (the leave prompt, drawn by the shared
        // UI package outside this dialog) was that layer's to answer; it still bubbles to the
        // document, where this dialog would read it as its own.
        if (details.reason === "escape-key") {
          const target = details.event.target;
          const inside = target instanceof Node && contentRef.current?.contains(target) === true;
          if (!inside && (hasEscLayers() || target !== document.body)) {
            // Left for that layer: the dialog stays, and the key goes on to the window.
            details.allowPropagation();
            return;
          }
        }
        onClose();
      }}
    >
      <DialogContent
        ref={contentRef}
        data-slot="paged-dialog"
        // DESIGN.md §Focus and state: a settings dialog opens on the first control of its page,
        // not on its own section list (Shift+Tab reaches the list); a page with no control yet
        // (still loading) starts on the page's scroll region.
        initialFocus={() => resolvePageFocus(paneRef.current, focusWatchRef)}
        className="flex h-svh flex-col gap-0 overflow-hidden p-0 [--dialog-pad:--spacing(4)] [--dialog-top:--spacing(4)] [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:h-160 sm:max-w-4xl md:flex-row"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {/* The rail's box: at phone width it ends short of the dialog's ×, so the strip inside it
            fades at both of its own edges; from `md` up it is the column beside the page. */}
        <div
          data-slot="paged-dialog-rail"
          className="flex min-h-0 shrink-0 border-b bg-sidebar max-md:pe-11 md:w-56 md:border-e md:border-b-0"
        >
          <nav
            ref={setRail}
            aria-label={title}
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-2 [--scroll-fade-size:--spacing(8)] max-md:scroll-fade-x md:flex-col md:gap-4 md:overflow-x-hidden md:overflow-y-auto md:p-3 md:scroll-fade-y"
          >
            {groups.map((group) => (
              <div key={group.key} className="flex shrink-0 gap-1 md:flex-col md:gap-px">
                {showGroupHeadings && group.label !== undefined && (
                  <p
                    data-slot="paged-dialog-group-label"
                    className="px-2 pb-1 text-xs font-medium text-muted-foreground max-md:hidden"
                  >
                    {group.label}
                  </p>
                )}
                {group.items.map((item) => (
                  <RailEntry
                    key={item.key}
                    item={item}
                    active={item.key === active}
                    onSelectKey={handleSelectRail}
                  />
                ))}
              </div>
            ))}
          </nav>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* The page's title. At phone width the selected tab right above already says it, so
              no page draws it there; what a heading says besides the label (a plugin page's
              version) moves into the About fold below. */}
          <header className="flex min-h-14 shrink-0 items-center border-b px-4 py-2 pe-14 sm:px-6 sm:pe-14 max-md:hidden">
            <h2
              ref={headingRef}
              className="flex min-w-0 items-center gap-2 font-heading text-lg font-semibold"
            >
              {pageItem?.heading ?? pageLabel}
              {pageItem?.info !== undefined && (
                <InfoPopover subject={pageLabel}>{pageItem.info}</InfoPopover>
              )}
            </h2>
          </header>
          {/* With the heading gone at phone width, its "?" has no title to stand beside: the
              explanation is a fold that names itself, above the page's scroll region so a page
              that fills the region keeps its full height. */}
          {(pageItem?.info !== undefined || pageItem?.aboutMeta !== undefined) && (
            <Fold className="shrink-0 px-4 pt-3 md:hidden">
              <FoldTrigger size="sm">{aboutLabel?.(pageLabel) ?? pageLabel}</FoldTrigger>
              <FoldContent>
                {pageItem.aboutMeta !== undefined && (
                  <p className="pt-1 font-mono text-sm text-muted-foreground tabular-nums">
                    {pageItem.aboutMeta}
                  </p>
                )}
                {pageItem.info !== undefined && (
                  <p className="pt-1 text-sm text-pretty text-muted-foreground">{pageItem.info}</p>
                )}
              </FoldContent>
            </Fold>
          )}
          <div
            ref={paneRef}
            tabIndex={0}
            role="region"
            aria-label={pageLabel}
            data-slot="paged-dialog-pane"
            className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-4 py-5 [--scroll-fade-size:--spacing(8)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid sm:px-6 sm:py-6"
          >
            <ActionsSlot.Provider value={actionsStore}>{shown.current.body}</ActionsSlot.Provider>
          </div>
          {/* The fixed action row: drawn as nothing unless the page fills it. */}
          <div
            ref={setActionsRow}
            data-slot="paged-dialog-actions"
            className="shrink-0 px-4 pt-2 pb-4 empty:hidden sm:px-6 sm:pb-6"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

const TABBABLE =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/**
 * The first visible control inside a PagedDialog's page, else the page's scroll region. A "?"
 * beside a field's label explains it rather than acting on it, so focus passes over it.
 */
function firstPageControl(pane: HTMLElement | null): HTMLElement | true {
  if (!pane) return true;
  const candidates = pane.querySelectorAll<HTMLElement>(TABBABLE);
  let fallbackInfo: HTMLElement | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i]!;
    if (el.tabIndex < 0 || el.hidden || el.closest('[inert], [aria-hidden="true"]')) continue;
    if (el.getClientRects().length === 0) continue;
    if (!el.matches('[data-slot="info-popover-trigger"]')) return el;
    if (fallbackInfo === null) fallbackInfo = el;
  }
  return fallbackInfo ?? pane;
}

function stopPageFocusWatch(watchRef: { current: (() => void) | null }): void {
  watchRef.current?.();
  watchRef.current = null;
}

/**
 * Resolves a PagedDialog page's initial focus target via `firstPageControl`. When the page is
 * still loading and falls back to the scroll region, watches `pane` until the first control
 * arrives and moves focus there only if focus is still on `pane`; disconnects on arrival or blur.
 */
function resolvePageFocus(
  pane: HTMLElement | null,
  watchRef: { current: (() => void) | null },
): HTMLElement | true {
  stopPageFocusWatch(watchRef);
  const target = firstPageControl(pane);
  if (!pane || target !== pane) return target;

  const observer = new MutationObserver(() => {
    const next = firstPageControl(pane);
    if (!(next instanceof HTMLElement) || next === pane) return;
    stop();
    if (document.activeElement === pane) next.focus();
  });
  const stop = () => {
    observer.disconnect();
    pane.removeEventListener("blur", stop);
    if (watchRef.current === stop) watchRef.current = null;
  };
  watchRef.current = stop;
  pane.addEventListener("blur", stop);
  observer.observe(pane, { childList: true, subtree: true, attributes: true });
  return pane;
}

/** One page on the rail: its drawing, its name and its count; the active page is filled. */
const RailEntry = memo(function RailEntry<K extends string>({
  item,
  active,
  onSelectKey,
}: {
  item: PagedDialogItem<K>;
  active: boolean;
  onSelectKey: (key: K) => void;
}) {
  const icon =
    item.icon === undefined ? null : typeof item.icon === "string" ? (
      <PageIconMark name={item.icon} />
    ) : (
      item.icon
    );
  return (
    <SidebarMenuButton
      size="compact"
      isActive={active}
      aria-current={active ? "page" : undefined}
      {...(item.ariaLabel !== undefined ? { "aria-label": item.ariaLabel } : {})}
      onClick={() => onSelectKey(item.key)}
      className="shrink-0 max-md:w-auto"
    >
      {icon}
      <span className="min-w-0 flex-1 text-start whitespace-nowrap md:truncate">{item.label}</span>
      {item.badge}
    </SidebarMenuButton>
  );
}) as <K extends string>(props: {
  item: PagedDialogItem<K>;
  active: boolean;
  onSelectKey: (key: K) => void;
}) => ReactNode;

/**
 * A row held to the bottom edge of a PagedDialog's page while it scrolls under it (a table's
 * pager), resting at the end of the page once scrolled there.
 */
export function PagedDialogFoot({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "sticky -bottom-5 -mb-5 border-t bg-popover pt-2 pb-5 sm:-bottom-6 sm:-mb-6 sm:pb-6",
        className,
      )}
    >
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Small helpers

/**
 * A select over a short list of labelled choices: the kit's Select with its items, so the trigger
 * shows the label rather than the value. `onChange` gets only values the list holds. It is the
 * field size by default, the height of the inputs beside it; a toolbar of small controls passes
 * `size="sm"`.
 */
export function ChoiceSelect<T extends string>({
  value,
  options,
  onChange,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  size = "default",
  variant = "default",
  disabled,
  className,
  id,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  "aria-label": string;
  "aria-describedby"?: string;
  size?: "sm" | "default";
  /** `plain`: a settings row's compact trigger (no edge, ⌃⌄ at the end). */
  variant?: "default" | "plain";
  disabled?: boolean;
  className?: string;
  id?: string;
}) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const hit = options.find((option) => option.value === next);
        if (hit !== undefined) onChange(hit.value);
      }}
    >
      <SelectTrigger
        size={size}
        variant={variant}
        aria-label={ariaLabel}
        {...(ariaDescribedBy !== undefined ? { "aria-describedby": ariaDescribedBy } : {})}
        className={cn("min-w-0", className)}
        {...(id !== undefined ? { id } : {})}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** An icon-only button with its name as its tooltip (R5): the name and the tooltip are one string. */
export function IconAction({
  label,
  onClick,
  disabled,
  children,
  variant = "ghost",
  size = "icon-sm",
  className,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
  variant?: "ghost" | "outline";
  size?: "icon-xs" | "icon-sm";
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={variant}
            size={size}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className={className}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------------------------------------
// The Settings route's sections (the kit's InsetGroup): a heading and its line over one card of
// rows. A row is an icon in a soft tile, the setting's name with what it means under it, and its
// control at the end (a select, a switch, a button to a sub-page). A note on the card as a whole
// is its footnote. A row or a card named by `anchor` is where a search result or an old page key
// lands (`/settings/<category>#<anchor>`): it scrolls into view and is lit for a moment
// (settings-anchor.ts).

const shown = (node: ReactNode) => node !== undefined && node !== null && node !== false;

/**
 * One section of settings: its heading and a line under it (what it holds, or who it applies to:
 * "Only you" / "Everyone on this server"), the card of rows, an optional footer (a typed form's
 * Reset and Save, `SettingsFormFooter`) and a footnote for the card as a whole.
 */
export function SettingsCard({
  anchor,
  title,
  description,
  action,
  footnote,
  footer,
  className,
  contentClassName,
  children,
}: {
  anchor?: string;
  title?: ReactNode;
  description?: ReactNode;
  /** At the right of the heading: what adds a row to the card, small buttons. */
  action?: ReactNode;
  footnote?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** The card's own, around its rows. */
  contentClassName?: string;
  children: ReactNode;
}) {
  const heading = (
    <>
      {shown(title) && <InsetGroupLabel>{title}</InsetGroupLabel>}
      {shown(description) && <InsetGroupDescription>{description}</InsetGroupDescription>}
    </>
  );
  return (
    <InsetGroup className={cn("scroll-mt-6", className)}>
      {shown(action) ? (
        <InsetGroupHeader>
          <div>{heading}</div>
          <InsetGroupAction>{action}</InsetGroupAction>
        </InsetGroupHeader>
      ) : (
        heading
      )}
      <InsetGroupContent data-settings-anchor={anchor} className={contentClassName}>
        {children}
        {footer}
      </InsetGroupContent>
      {shown(footnote) && <InsetGroupFootnote>{footnote}</InsetGroupFootnote>}
    </InsetGroup>
  );
}

/** A row's icon: a Kubai line drawing (`kubai-icons-react/line`), drawn in the row's soft tile. */
export type RowIcon = KubaiIconComponent;

/**
 * The row's mark: its line icon in a soft tile, or the caller's own (a plugin's icon, an avatar),
 * which has its own shape and stands on the card itself.
 */
export function RowMedia({
  icon,
  color,
  tile,
  media,
}: {
  icon?: RowIcon | undefined;
  color?: KindColor | undefined;
  /** What stands in the soft tile where it is no line icon: the dot of a state. */
  tile?: ReactNode;
  media?: ReactNode;
}) {
  if (shown(media))
    return (
      <ItemMedia variant="icon" className="bg-transparent">
        {media}
      </ItemMedia>
    );
  if (icon === undefined && !shown(tile)) return null;
  return (
    <ItemMedia variant="icon" color={color}>
      {icon ? <ControlIcon icon={icon} /> : tile}
    </ItemMedia>
  );
}

/**
 * One setting in a card: its icon, its name (pointing at the control by `labelFor`, or naming a
 * group by `labelId`), what it means under the name (`description`, a switch's too: the owner's
 * ruling of 2026-12-22 for the Settings route), its current state (`status`), an error, and the
 * control at the end edge.
 */
/** The ids of a row's description, status and error, which its control is described by. */
function rowLineIds(base: string) {
  return { description: `${base}-description`, status: `${base}-status`, error: `${base}-error` };
}

/** `aria-describedby` for a row's control: whichever of its lines are on screen, in order. */
export function rowDescribedBy(
  base: string,
  lines: { description?: ReactNode; status?: ReactNode; error?: ReactNode },
): string | undefined {
  const ids = rowLineIds(base);
  const on = (["description", "status", "error"] as const).filter((k) => shown(lines[k]));
  return on.length === 0 ? undefined : on.map((k) => ids[k]).join(" ");
}

/**
 * Beside its text (a card of 28rem or more; under that it stands below), a control leaves the text
 * 11rem of what the card's padding, the icon's tile and the gaps leave (22 units): a field gets
 * narrower, a long value or a second button takes another line. A Segmented moves under the text
 * by itself. A typed field (`data-field`) stays under it to 32rem: with less beside the text, its
 * placeholder would be cut.
 */
const BESIDE_TEXT = [
  "@md:not-has-[>:is([data-slot=segmented],[data-field])]:max-w-[calc(100cqi-11rem-var(--spacing)*22)]",
  "@lg:has-[>[data-field]]:max-w-[calc(100cqi-11rem-var(--spacing)*22)]",
  "@max-lg:has-[>[data-field]]:basis-full",
].join(" ");
/** Under the text of a row with a tile, a typed field starts where the text does. */
const UNDER_TEXT =
  "@max-lg:has-[>[data-field]]:ms-[calc(var(--spacing)*11)] @max-lg:has-[>[data-field]]:max-w-[calc(100%-var(--spacing)*11)]";

export function SettingsRow({
  rowId: givenRowId,
  icon,
  label,
  labelFor,
  labelId,
  info,
  subject,
  description,
  status,
  error,
  anchor,
  disabled,
  tile,
  media,
  beside,
  className,
  descriptionClassName,
  actionsClassName,
  children,
}: {
  /**
   * The base of the ids of the row's lines (`<rowId>-description`, `-status`, `-error`), for a
   * control the caller draws itself; generated when omitted.
   */
  rowId?: string;
  icon?: RowIcon;
  label: ReactNode;
  labelFor?: string;
  labelId?: string;
  /** What is too long to stand under the name: behind a "?" after it. */
  info?: ReactNode;
  /** What `info` explains, for the "?"'s accessible name, where `label` is no plain text. */
  subject?: string;
  /** What the setting means or changes, under its name. */
  description?: ReactNode;
  /** The setting's current condition (why it is held, what it uses now), after the description. */
  status?: ReactNode;
  error?: ReactNode;
  anchor?: string;
  disabled?: boolean | undefined;
  /** What stands in the icon's tile where it is no line icon: the dot of a state. */
  tile?: ReactNode;
  /** A mark of the row's own in place of the line icon (an avatar, a plugin's icon). */
  media?: ReactNode;
  /** Its control is one short button: it stays at the row's end in a narrow card too. */
  beside?: boolean;
  className?: string;
  descriptionClassName?: string;
  /** Where the control stands, in place of the usual room beside the text. */
  actionsClassName?: string;
  /** The control; a function receives the `aria-describedby` that names the row's lines. */
  children?: ReactNode | ((describedBy: string | undefined) => ReactNode);
}) {
  const fallbackRowId = useId();
  const rowId = givenRowId ?? fallbackRowId;
  const ids = rowLineIds(rowId);
  const control =
    typeof children === "function"
      ? children(rowDescribedBy(rowId, { description, status, error }))
      : children;
  const name =
    labelFor !== undefined ? (
      <label htmlFor={labelFor} className="min-w-0 text-pretty">
        {label}
      </label>
    ) : (
      <span {...(labelId !== undefined ? { id: labelId } : {})} className="min-w-0 text-pretty">
        {label}
      </span>
    );
  return (
    <Item
      size="sm"
      data-settings-anchor={anchor}
      data-disabled={disabled || undefined}
      className={cn("scroll-mt-6", className)}
    >
      <RowMedia icon={icon} tile={tile} media={media} />
      <ItemContent>
        <ItemTitle className="gap-1 font-normal">
          {name}
          {shown(info) && (
            <InfoPopover {...(subject !== undefined ? { subject } : {})}>{info}</InfoPopover>
          )}
        </ItemTitle>
        {shown(description) && (
          <ItemDescription id={ids.description} className={descriptionClassName}>
            {description}
          </ItemDescription>
        )}
        {shown(status) && <ItemDescription id={ids.status}>{status}</ItemDescription>}
        <FieldError id={ids.error} className="scroll-my-6 text-xs text-balance break-keep">
          {error}
        </FieldError>
      </ItemContent>
      {control !== undefined && control !== null && (
        <ItemActions
          beside={beside}
          className={cn(
            actionsClassName ?? [BESIDE_TEXT, (icon ?? media) !== undefined && UNDER_TEXT],
          )}
        >
          {control}
        </ItemActions>
      )}
    </Item>
  );
}

/** A row that is on its way: its mark, its name and the line under it, as tall as the row will be. */
export function SettingsRowSkeleton() {
  return (
    <Item aria-hidden size="sm">
      <ItemMedia>
        <Skeleton className="size-8 rounded-lg" />
      </ItemMedia>
      <ItemContent className="gap-1.5">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </ItemContent>
    </Item>
  );
}

/** An on/off setting: the row and its Switch, which commits when flipped. */
export function SettingsSwitchRow({
  id,
  icon,
  label,
  description,
  status,
  checked,
  onChange,
  disabled,
  anchor,
}: {
  id?: string;
  icon?: RowIcon;
  label: string;
  /** What turning it on does. */
  description?: ReactNode;
  /** The switch's current condition (why it is held, what it uses now). */
  status?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  anchor?: string;
}) {
  const fallbackId = useId();
  const switchId = id ?? fallbackId;
  return (
    <SettingsRow
      label={label}
      labelFor={switchId}
      description={description}
      status={status}
      disabled={disabled}
      {...(icon !== undefined ? { icon } : {})}
      {...(anchor !== undefined ? { anchor } : {})}
    >
      {(describedBy) => (
        <Switch
          id={switchId}
          checked={checked}
          onCheckedChange={(next) => onChange(next)}
          disabled={disabled}
          aria-label={label}
          {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
        />
      )}
    </SettingsRow>
  );
}

/** A choice among labelled options: the row and a plain Select (⌃⌄), which commits on choice. */
export function SettingsSelectRow<T extends string>({
  id: givenId,
  icon,
  label,
  value,
  options,
  onChange,
  disabled,
  description,
  status,
  error,
  anchor,
}: {
  icon?: RowIcon;
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  disabled?: boolean;
  description?: ReactNode;
  status?: ReactNode;
  error?: ReactNode;
  anchor?: string;
  /** The select's id, which the label points at; generated when omitted. */
  id?: string;
}) {
  const fallbackId = useId();
  const id = givenId ?? fallbackId;
  return (
    <SettingsRow
      label={label}
      labelFor={id}
      description={description}
      status={status}
      error={error}
      disabled={disabled}
      {...(icon !== undefined ? { icon } : {})}
      {...(anchor !== undefined ? { anchor } : {})}
    >
      {(describedBy) => (
        <ChoiceSelect
          id={id}
          variant="plain"
          aria-label={label}
          value={value}
          options={options}
          onChange={onChange}
          {...(describedBy !== undefined ? { "aria-describedby": describedBy } : {})}
          {...(disabled !== undefined ? { disabled } : {})}
          // Choices still on their way: the row keeps the room, and the picker is drawn with its value.
          {...(options.length === 0 ? { className: "invisible" } : {})}
        />
      )}
    </SettingsRow>
  );
}

/**
 * A row that opens a sub-page or another screen (`to`, an address in the app). The whole row is the
 * link; at its end a value or a count, then the button-shaped "Configure" (`action` names another
 * verb), so it reads as the reference's row button while one press anywhere on the row opens it.
 * With `chevron` it ends in an arrow instead: on a page of many such rows a button in each is noise.
 */
export function SettingsLinkRow({
  icon,
  color,
  label,
  to,
  value,
  action,
  chevron = false,
  media,
  description,
  anchor,
  ariaLabel,
}: {
  icon?: RowIcon;
  /** The kind of thing it leads to, where the rows of a page are of several. */
  color?: KindColor;
  label: ReactNode;
  to: string;
  value?: ReactNode;
  /** The button's word; "Configure" when omitted. */
  action?: string;
  /** An arrow in place of the button. */
  chevron?: boolean;
  media?: ReactNode;
  description?: ReactNode;
  anchor?: string;
  ariaLabel?: string;
}) {
  const render = <Link to={to} {...(ariaLabel !== undefined ? { "aria-label": ariaLabel } : {})} />;
  return (
    <Item
      size="sm"
      render={render}
      data-settings-anchor={anchor}
      className="group/link scroll-mt-6 text-start"
    >
      <RowMedia icon={icon} color={color} media={media} />
      <ItemContent>
        <ItemTitle className="font-normal">
          <span className="min-w-0 text-pretty">{label}</span>
        </ItemTitle>
        {shown(description) && <ItemDescription>{description}</ItemDescription>}
      </ItemContent>
      {chevron ? (
        <ItemNext>{value}</ItemNext>
      ) : (
        <ItemActions>
          {shown(value) && <span className="text-sm text-muted-foreground">{value}</span>}
          <span aria-hidden className={buttonVariants({ variant: "secondary", size: "sm" })}>
            {action ?? S.settingsPage.configure}
          </span>
        </ItemActions>
      )}
    </Item>
  );
}

/** A row holding a whole control of its own (a list, a table, a picker) across the card's width. */
export function SettingsBlock({
  anchor,
  className,
  children,
}: {
  anchor?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-settings-anchor={anchor} className={cn("scroll-mt-6 px-4 py-3", className)}>
      {children}
    </div>
  );
}

/**
 * A typed form's Reset and Save, the card's last row: it unfolds while the form has unsaved edits
 * (or its save is in flight) and folds away once they are saved or reset.
 */
export function SettingsFormFooter({
  dirty,
  busy = false,
  onReset,
  onSave,
  saveLabel,
  resetLabel,
  extra,
  open = false,
}: {
  dirty: boolean;
  busy?: boolean;
  onReset: () => void;
  onSave: () => void;
  saveLabel: string;
  resetLabel: string;
  /** Another action of the form (restore defaults), drawn before Reset. */
  extra?: ReactNode;
  /** Keeps the row open when clean too: while `extra` has something to do. */
  open?: boolean;
}) {
  return (
    <InsetGroupFooter open={open || dirty || busy}>
      {extra}
      <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={onReset}>
        {resetLabel}
      </Button>
      <Button size="sm" disabled={!dirty || busy} onClick={onSave}>
        {busy && <Spinner />}
        {saveLabel}
      </Button>
    </InsetGroupFooter>
  );
}

/**
 * Footnote sentences joined into one paragraph: a space after a Latin sentence, none after a
 * Chinese full-width one.
 */
export function sentences(...parts: ReadonlyArray<string | undefined | false>): string {
  return parts
    .filter((p): p is string => typeof p === "string" && p !== "")
    .reduce(
      (text, part) =>
        text === "" ? part : /[　-〿＀-￯]$/.test(text) ? text + part : `${text} ${part}`,
      "",
    );
}
