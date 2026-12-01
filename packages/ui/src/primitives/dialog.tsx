/**
 * Compound Dialog family (`Dialog`, `DialogContent`, `DialogHeader`, `DialogTitle`,
 * `DialogDescription`, `DialogBody`, `DialogFooter`).
 *
 * Produces the exact portal, `ui-scrim`, `ui-glass`, `data-slot="head|body|foot"`, Escape-layer,
 * focus-trap and safe-area DOM structure of `Modal`, while composing through explicit JSX slots.
 * Accepts both `onClose` (for `useGuardedClose` form dialogs) and `onOpenChange`.
 */
import { Children, createContext, useCallback, useContext, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { HTMLAttributes, ReactNode } from "react";
import { ButtonSizeContext } from "../components/actions/button/button";
import { CloseButton } from "../components/actions/close-button/close-button";
import { useDialogLayer } from "../components/overlays/esc-layers/esc-layers";
import { InfoPopover } from "../components/overlays/info-popover/info-popover";
import { ICON_GAP } from "../icon-scale";

interface DialogContextValue {
  open: boolean;
  close: () => void;
  titleId: string;
  descriptionId: string;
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
  /** Called when Escape, the scrim or the header close button dismisses the dialog. */
  onClose?: () => void;
  /** Standard controlled open-state callback; `onOpenChange(false)` invokes on dismissal. */
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

export function Dialog({ open, onClose, onOpenChange, children }: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const close = useCallback(() => {
    onClose?.();
    onOpenChange?.(false);
  }, [onClose, onOpenChange]);

  if (!open) return null;
  return (
    <DialogContext.Provider value={{ open, close, titleId, descriptionId }}>
      {children}
    </DialogContext.Provider>
  );
}

export interface DialogContentProps {
  children?: ReactNode;
  /** Panel width class from `sm:` upward (defaults to `sm:max-w-md`). */
  widthClass?: string;
  /** Extra classes on the dialog panel. */
  className?: string;
  /** Accessible name for a headerless dialog (replaces `aria-labelledby`). */
  ariaLabel?: string;
  /** Fill the full screen on phone viewports and lay the panel out as a flex column. */
  fullScreenOnPhone?: boolean;
}

export function DialogContent({
  children,
  widthClass,
  className,
  ariaLabel,
  fullScreenOnPhone,
}: DialogContentProps) {
  const { open, close, titleId } = useDialogContext();
  const panelRef = useRef<HTMLDivElement>(null);
  const { onKeyDown: onPanelKeyDown } = useDialogLayer(open, panelRef, close);

  return createPortal(
    <div
      className="ui-scrim anim-fade fixed inset-0 z-modal flex items-end justify-center bg-[var(--ui-overlay-backdrop)] p-0 pt-[var(--window-band-height,0px)] sm:items-center sm:p-4 sm:pt-[calc(var(--window-band-height,0px)+1rem)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        {...(ariaLabel !== undefined
          ? { "aria-label": ariaLabel }
          : { "aria-labelledby": titleId })}
        tabIndex={-1}
        onKeyDown={onPanelKeyDown}
        className={`ui-glass anim-pop w-full ${widthClass ?? "sm:max-w-md"} ${
          fullScreenOnPhone
            ? "flex h-[calc(100dvh-var(--window-band-height,0px))] flex-col pt-[env(safe-area-inset-top)] sm:pt-0"
            : "rounded-t-lg"
        } border border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl sm:rounded-lg sm:pb-0${className ? ` ${className}` : ""}`}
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
  const count = Children.toArray(children).length;
  return (
    <div
      data-slot="head"
      className={`flex items-center justify-between border-b border-line px-4 py-3${className ? ` ${className}` : ""}`}
    >
      {count > 1 ? <div className="min-w-0 flex-1">{children}</div> : children}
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
  const { titleId } = useDialogContext();
  const label = infoLabel ?? (typeof children === "string" ? children : undefined);
  return (
    <h2
      id={titleId}
      className={`flex min-w-0 items-center ${ICON_GAP.row} text-base font-semibold${className ? ` ${className}` : ""}`}
    >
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
  const { descriptionId } = useDialogContext();
  return (
    <p
      id={descriptionId}
      className={`mt-1 text-xs text-fg-muted${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </p>
  );
}

export function DialogBody({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="body"
      className={`max-h-[70vh] overflow-y-auto px-4 py-4${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export function DialogFooter({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return (
    <ButtonSizeContext.Provider value="sm">
      <div
        data-slot="foot"
        className={`flex flex-wrap justify-end gap-2 border-t border-line px-4 py-3${className ? ` ${className}` : ""}`}
        {...rest}
      >
        {children}
      </div>
    </ButtonSizeContext.Provider>
  );
}
