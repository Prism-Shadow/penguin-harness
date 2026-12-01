/**
 * Compound Dialog family (`Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`,
 * `DialogDescription`, `DialogBody`, `DialogFooter`).
 *
 * Produces the exact portal, `ui-scrim`, `ui-glass`, `data-slot="head|body|foot"`, Escape-layer,
 * focus-trap and safe-area DOM structure of `Modal`, while composing through explicit JSX slots.
 * Accepts both `onClose` (for `useGuardedClose` form dialogs) and `onOpenChange`.
 */
import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { ButtonSizeContext } from "../components/actions/button/button";
import { CloseButton } from "../components/actions/close-button/close-button";
import { useDialogLayer } from "../components/overlays/esc-layers/esc-layers";
import { InfoPopover } from "../components/overlays/info-popover/info-popover";
import { ICON_GAP } from "../icon-scale";
import { flattenChildren, hasDescendantElement } from "./children";
import { cn } from "./cn";

interface DialogContextValue {
  open: boolean;
  close: () => void;
  titleId: string;
  descriptionId: string;
  titleMounted: boolean;
  descriptionMounted: boolean;
  registerTitle: () => () => void;
  registerDescription: () => () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useOptionalDialogContext(): DialogContextValue | null {
  return useContext(DialogContext);
}

export function useDialogContext(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (ctx === null) {
    throw new Error("Dialog subcomponents must be rendered inside <Dialog>.");
  }
  return ctx;
}

export interface DialogProps {
  open: boolean;
  /**
   * Called when Escape, the scrim or the header close button requests dismissal.
   * When provided, `onClose` owns the close decision (for example via `useGuardedClose`)
   * and `onOpenChange(false)` is NOT called alongside it.
   */
  onClose?: () => void;
  /**
   * Standard controlled open-state callback; `onOpenChange(false)` is invoked on dismissal
   * only when `onClose` is not provided.
   */
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

export function Dialog({ open, onClose, onOpenChange, children }: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const [titleCount, setTitleCount] = useState(0);
  const [descriptionCount, setDescriptionCount] = useState(0);

  const close = useCallback(() => {
    if (onClose !== undefined) {
      onClose();
    } else {
      onOpenChange?.(false);
    }
  }, [onClose, onOpenChange]);

  const registerTitle = useCallback(() => {
    setTitleCount((c) => c + 1);
    return () => setTitleCount((c) => Math.max(0, c - 1));
  }, []);

  const registerDescription = useCallback(() => {
    setDescriptionCount((c) => c + 1);
    return () => setDescriptionCount((c) => Math.max(0, c - 1));
  }, []);

  const value = useMemo<DialogContextValue>(
    () => ({
      open,
      close,
      titleId,
      descriptionId,
      titleMounted: titleCount > 0,
      descriptionMounted: descriptionCount > 0,
      registerTitle,
      registerDescription,
    }),
    [
      open,
      close,
      titleId,
      descriptionId,
      titleCount,
      descriptionCount,
      registerTitle,
      registerDescription,
    ],
  );

  if (!open) return null;
  return <DialogContext.Provider value={value}>{children}</DialogContext.Provider>;
}

export interface DialogContentProps extends HTMLAttributes<HTMLDivElement> {
  ref?: Ref<HTMLDivElement>;
  children?: ReactNode;
  /** Panel width class from `sm:` upward (defaults to `sm:max-w-md`). */
  widthClass?: string;
  /** Extra classes on the dialog panel. */
  className?: string;
  /** Accessible name for a headerless dialog (replaces `aria-labelledby`). */
  ariaLabel?: string;
  /** Fill the full screen on phone viewports and lay the panel out as a flex column. */
  fullScreenOnPhone?: boolean;
  [key: `data-${string}`]: string | number | boolean | undefined;
}

export function DialogContent({
  ref: externalRef,
  children,
  widthClass,
  className,
  ariaLabel,
  fullScreenOnPhone,
  onKeyDown: externalOnKeyDown,
  "aria-label": ariaLabelAttr,
  "aria-labelledby": ariaLabelledByAttr,
  "aria-describedby": ariaDescribedByAttr,
  tabIndex = -1,
  ...rest
}: DialogContentProps) {
  const { open, close, titleId, descriptionId, titleMounted, descriptionMounted } =
    useDialogContext();
  const panelRef = useRef<HTMLDivElement>(null);
  const { onKeyDown: onPanelKeyDown } = useDialogLayer(open, panelRef, close);

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      panelRef.current = node;
      if (typeof externalRef === "function") {
        externalRef(node);
      } else if (externalRef !== undefined && externalRef !== null) {
        (externalRef as { current: HTMLDivElement | null }).current = node;
      }
    },
    [externalRef],
  );

  const hasTitle =
    titleMounted || hasDescendantElement(children, DialogTitle as (props: never) => ReactNode);
  const hasDescription =
    descriptionMounted ||
    hasDescendantElement(children, DialogDescription as (props: never) => ReactNode);

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const resolvedAriaLabelledBy =
    ariaLabelledByAttr ?? (resolvedAriaLabel === undefined && hasTitle ? titleId : undefined);
  const resolvedAriaDescribedBy =
    ariaDescribedByAttr ?? (hasDescription ? descriptionId : undefined);

  const baseClass = `ui-glass anim-pop w-full ${widthClass ?? "sm:max-w-md"} ${
    fullScreenOnPhone
      ? "flex h-[calc(100dvh-var(--window-band-height,0px))] flex-col pt-[env(safe-area-inset-top)] sm:pt-0"
      : "rounded-t-lg"
  } border border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl sm:rounded-lg sm:pb-0`;

  return createPortal(
    <div
      className="ui-scrim anim-fade fixed inset-0 z-modal flex items-end justify-center bg-[var(--ui-overlay-backdrop)] p-0 pt-[var(--window-band-height,0px)] sm:items-center sm:p-4 sm:pt-[calc(var(--window-band-height,0px)+1rem)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={setRefs}
        role="dialog"
        aria-modal="true"
        {...(resolvedAriaLabel !== undefined ? { "aria-label": resolvedAriaLabel } : {})}
        {...(resolvedAriaLabelledBy !== undefined
          ? { "aria-labelledby": resolvedAriaLabelledBy }
          : {})}
        {...(resolvedAriaDescribedBy !== undefined
          ? { "aria-describedby": resolvedAriaDescribedBy }
          : {})}
        tabIndex={tabIndex}
        onKeyDown={(e) => {
          externalOnKeyDown?.(e);
          onPanelKeyDown(e);
        }}
        className={className ? cn(baseClass, className) : baseClass}
        {...rest}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface DialogHeaderProps {
  children?: ReactNode;
  /** Accessible name for the header's close cross; defaults to the UI dictionary's "Close". */
  closeLabel?: string;
  /** Hide the default close button when the header supplies custom controls. */
  hideClose?: boolean;
  className?: string;
}

export function DialogHeader({
  children,
  closeLabel,
  hideClose = false,
  className,
}: DialogHeaderProps) {
  const { close } = useDialogContext();
  const items = flattenChildren(children);
  const baseClass = "flex items-center justify-between border-b border-line px-4 py-3";
  return (
    <div data-slot="head" className={className ? cn(baseClass, className) : baseClass}>
      {items.length > 1 ? <div className="min-w-0 flex-1">{children}</div> : children}
      {!hideClose && <CloseButton onClose={close} label={closeLabel} />}
    </div>
  );
}

export interface DialogTitleProps {
  children?: ReactNode;
  /** Semantic explanation disclosed behind a "?" immediately beside the title. */
  info?: ReactNode;
  /** Explicit accessible subject for `info` when `children` is not a plain string. */
  infoLabel?: string;
  className?: string;
}

export function DialogTitle({ children, info, infoLabel, className }: DialogTitleProps) {
  const { titleId, registerTitle } = useDialogContext();
  useLayoutEffect(() => registerTitle(), [registerTitle]);
  const label = infoLabel ?? (typeof children === "string" ? children : undefined);
  const baseClass = `flex min-w-0 items-center ${ICON_GAP.row} text-base font-semibold`;
  return (
    <h2 id={titleId} className={className ? cn(baseClass, className) : baseClass}>
      {children}
      {info !== undefined && <InfoPopover label={label}>{info}</InfoPopover>}
    </h2>
  );
}

export function DialogDescription({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  const { descriptionId, registerDescription } = useDialogContext();
  useLayoutEffect(() => registerDescription(), [registerDescription]);
  const baseClass = "mt-1 text-xs text-fg-muted";
  return (
    <p id={descriptionId} className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </p>
  );
}

export function DialogBody({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "max-h-[70vh] overflow-y-auto px-4 py-4";
  return (
    <div data-slot="body" className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export function DialogFooter({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3";
  return (
    <ButtonSizeContext.Provider value="sm">
      <div data-slot="foot" className={className ? cn(baseClass, className) : baseClass} {...rest}>
        {children}
      </div>
    </ButtonSizeContext.Provider>
  );
}
