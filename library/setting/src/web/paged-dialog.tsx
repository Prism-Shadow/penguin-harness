/**
 * A dialog of several pages (the Project settings): their names on a rail, on a phone a strip on
 * top, the page beside it in its own scroller, and under that the page's own actions, fixed.
 */
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Fold,
  FoldContent,
  FoldTrigger,
  InfoPopover,
  SidebarMenuButton,
  cn,
  fadeIn,
  fadeOut,
} from "@prismshadow/penguin-kit";
import { hasEscLayers } from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./page-icons";

/** The dialog's fixed row for a page's actions; null outside a dialog. */
const ActionsRow = createContext<HTMLElement | null>(null);

/**
 * A page's body and, where it saves explicitly, its actions. In a PagedDialog they stand in the
 * fixed row under the page, so Save stays in reach however long the page; elsewhere they end it.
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
  const slot = useContext(ActionsRow);
  const row = actions !== undefined && (
    <div data-slot="settings-actions" className="flex flex-wrap items-center justify-end gap-2">
      {actions}
    </div>
  );
  return (
    <section className={cn("flex flex-col gap-10", className)}>
      {children}
      {row &&
        (slot !== null ? createPortal(row, slot) : <div className="border-t pt-4">{row}</div>)}
    </section>
  );
}

export interface PagedDialogItem<K extends string> {
  key: K;
  label: string;
  /** Its drawing, by its name in the page icons. */
  icon?: string;
  /** What the page is, behind the "?" beside its heading. */
  info?: ReactNode;
}

export interface PagedDialogGroup<K extends string> {
  key: string;
  items: ReadonlyArray<PagedDialogItem<K>>;
}

const canAnimate = (el: HTMLElement | null): el is HTMLElement =>
  el !== null && typeof el.animate === "function";

/**
 * The page drawn. A switch is a fade-through: the old page fades out where it stands and is drawn
 * until it has, then the new one fades in.
 */
function usePageDrawn<K extends string>(
  active: K,
  children: ReactNode,
  parts: () => readonly (HTMLElement | null)[],
): { page: K; body: ReactNode } {
  const [page, setPage] = useState(active);
  const body = useRef(children);
  if (page === active) body.current = children;
  const leaving = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const drawn = parts().filter(canAnimate);
    if (page === active) {
      if (leaving.current.length === 0) return;
      for (const fade of leaving.current) fade.cancel();
      leaving.current = [];
      for (const el of drawn) fadeIn(el);
      return;
    }
    if (leaving.current.length === 0) leaving.current = drawn.flatMap((el) => fadeOut(el) ?? []);
    if (leaving.current.length === 0) return setPage(active);
    let current = true;
    void Promise.all(leaving.current.map((fade) => fade.finished)).then(
      () => current && setPage(active),
      () => undefined,
    );
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `parts` reads refs
  }, [page, active]);
  return { page, body: body.current };
}

const CONTROL =
  'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), button:not([disabled]), a[href], [contenteditable="true"], [tabindex]:not([tabindex="-1"])';

/** The first control on screen in the page; the "?" beside a label explains, and is passed over. */
function firstControl(pane: HTMLElement): HTMLElement | undefined {
  return [...pane.querySelectorAll<HTMLElement>(CONTROL)].find(
    (el) =>
      el.tabIndex >= 0 &&
      el.closest('[inert], [aria-hidden="true"], [data-slot="info-popover-trigger"]') === null &&
      el.getClientRects().length > 0,
  );
}

/**
 * Where the focus goes as a page opens: its first control, else its scroller, and from there on to
 * the first control that comes while the page loads, unless the reader has moved on.
 */
function pageFocus(pane: HTMLElement | null): HTMLElement | true {
  if (pane === null) return true;
  const control = firstControl(pane);
  if (control !== undefined) return control;
  const loading = new MutationObserver(() => {
    const next = firstControl(pane);
    if (next === undefined && pane.isConnected) return;
    stop();
    if (document.activeElement === pane) next?.focus();
  });
  const stop = () => {
    loading.disconnect();
    pane.removeEventListener("blur", stop);
  };
  pane.addEventListener("blur", stop);
  loading.observe(pane, { childList: true, subtree: true, attributes: true });
  // It has the focus for the arrow keys; a frame around the whole page would say nothing.
  pane.focus({ focusVisible: false } as FocusOptions);
  return pane;
}

/** Fades the actions in when they come without a switch of pages: the page has loaded. */
function useFillFade(row: HTMLElement | null): void {
  useEffect(() => {
    if (!canAnimate(row)) return;
    let filled = row.childElementCount > 0;
    const seen = new MutationObserver(() => {
      const now = row.childElementCount > 0;
      if (now && !filled && row.getAnimations().length === 0) fadeIn(row);
      filled = now;
    });
    seen.observe(row, { childList: true });
    return () => seen.disconnect();
  }, [row]);
}

/** On a phone the rail is a strip: brings the active page's name clear of its faded edges. */
function revealTab(rail: HTMLElement | null): void {
  const tab = rail?.querySelector<HTMLElement>('[aria-current="page"]');
  if (!rail || !tab || rail.scrollWidth <= rail.clientWidth) return;
  const strip = rail.getBoundingClientRect();
  const at = tab.getBoundingClientRect();
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const fade = Math.min(2 * rem, strip.width / 4);
  if (at.left >= strip.left + fade && at.right <= strip.right - fade) return;
  rail.scrollLeft += (at.left + at.right - strip.left - strip.right) / 2;
}

/**
 * The caller says which page is active, and `onClose` is every way out (Esc, the ×, a press
 * outside), so one with forms passes a guarded close.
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
  /** The dialog's name; the heading that is seen is the page's. */
  title: string;
  groups: ReadonlyArray<PagedDialogGroup<K>>;
  active: K;
  onSelect: (key: K) => void;
  /** Names the fold that holds a page's explanation on a phone ("About Proxy options"). */
  aboutLabel?: (page: string) => string;
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const { page, body } = usePageDrawn(active, children, () => [
    heading.current,
    pane.current,
    actions,
  ]);
  useFillFade(actions);
  useLayoutEffect(() => revealTab(rail.current), [active, actions]);
  useLayoutEffect(() => {
    // The control that had the focus went with the old page: on to the new one's first.
    const focused = document.activeElement;
    if (focused !== content.current && focused !== document.body) return;
    const next = pageFocus(pane.current);
    if (next !== true) next.focus();
  }, [page]);
  const item = groups.flatMap((group) => group.items).find(({ key }) => key === page);
  const label = item?.label ?? title;
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        // An Esc pressed in a layer over this dialog (the question before leaving) is that layer's.
        const target = details.event.target;
        const inside = target instanceof Node && content.current?.contains(target) === true;
        if (
          details.reason === "escape-key" &&
          !inside &&
          (hasEscLayers() || target !== document.body)
        ) {
          details.allowPropagation();
          return;
        }
        onClose();
      }}
    >
      <DialogContent
        ref={content}
        data-slot="paged-dialog"
        initialFocus={() => pageFocus(pane.current)}
        className="flex h-svh flex-col gap-0 overflow-hidden p-0 [--dialog-pad:--spacing(4)] [--dialog-top:--spacing(4)] [--scroll-hint-gap:0px] [--scroll-hint-pad:0px] sm:h-160 sm:max-w-4xl md:flex-row"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        {/* On a phone it ends short of the dialog's ×, so the strip fades at both of its edges. */}
        <div
          data-slot="paged-dialog-rail"
          className="flex min-h-0 shrink-0 border-b bg-sidebar max-md:pe-11 md:w-56 md:border-e md:border-b-0"
        >
          <nav
            ref={rail}
            aria-label={title}
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-2 [--scroll-fade-size:--spacing(8)] max-md:scroll-fade-x md:flex-col md:gap-4 md:overflow-x-hidden md:overflow-y-auto md:p-3 md:scroll-fade-y"
          >
            {groups.map((group) => (
              <div key={group.key} className="flex shrink-0 gap-1 md:flex-col md:gap-px">
                {group.items.map(({ key, label, icon }) => (
                  <SidebarMenuButton
                    key={key}
                    size="compact"
                    isActive={key === active}
                    aria-current={key === active ? "page" : undefined}
                    onClick={() => key !== active && onSelect(key)}
                    className="shrink-0 max-md:w-auto"
                  >
                    {icon !== undefined && <PageIconMark name={icon} />}
                    <span className="min-w-0 flex-1 text-start whitespace-nowrap md:truncate">
                      {label}
                    </span>
                  </SidebarMenuButton>
                ))}
              </div>
            ))}
          </nav>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Not on a phone: the tab right above says it already, and the "?" is a fold there. */}
          <header className="flex min-h-14 shrink-0 items-center border-b px-4 py-2 pe-14 sm:px-6 sm:pe-14 max-md:hidden">
            <h2
              ref={heading}
              className="flex min-w-0 items-center gap-2 font-heading text-lg font-semibold"
            >
              {label}
              {item?.info !== undefined && <InfoPopover subject={label}>{item.info}</InfoPopover>}
            </h2>
          </header>
          {item?.info !== undefined && (
            <Fold className="shrink-0 px-4 pt-3 md:hidden">
              <FoldTrigger size="sm">{aboutLabel?.(label) ?? label}</FoldTrigger>
              <FoldContent>
                <p className="pt-1 text-sm text-pretty text-muted-foreground">{item.info}</p>
              </FoldContent>
            </Fold>
          )}
          <div
            ref={pane}
            tabIndex={0}
            role="region"
            aria-label={label}
            data-slot="paged-dialog-pane"
            className="scroll-fade-y min-h-0 flex-1 overflow-y-auto px-4 py-5 [--scroll-fade-size:--spacing(8)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid sm:px-6 sm:py-6"
          >
            <ActionsRow.Provider value={actions}>{body}</ActionsRow.Provider>
          </div>
          <div
            ref={setActions}
            data-slot="paged-dialog-actions"
            className="shrink-0 px-4 pt-2 pb-4 empty:hidden sm:px-6 sm:pb-6"
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
