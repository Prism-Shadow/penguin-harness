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
import type { HTMLAttributes, ReactNode, Ref } from "react";
import { bodyPortal } from "../components/overlays/body-portal/body-portal";
import { CloseButton } from "../components/actions/close-button/close-button";
import { useDialogLayer } from "../components/overlays/esc-layers/esc-layers";
import { InfoPopover } from "../components/overlays/info-popover/info-popover";
import { ICON_GAP } from "../icon-scale";
import { ButtonSizeContext } from "./button";
import { dialogBoundaryTypes, findScopedElement, flattenChildren } from "./children";
import { cn } from "./cn";

interface DialogContextValue {
  open: boolean;
  close: () => void;
  titleId: string;
  descriptionId: string;
  registeredTitleId: string | undefined;
  registeredDescriptionId: string | undefined;
  registerTitle: (id: string) => () => void;
  registerDescription: (id: string) => () => void;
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
  const [titleIds, setTitleIds] = useState<readonly string[]>([]);
  const [descriptionIds, setDescriptionIds] = useState<readonly string[]>([]);

  const close = useCallback(() => {
    if (onClose !== undefined) {
      onClose();
    } else {
      onOpenChange?.(false);
    }
  }, [onClose, onOpenChange]);

  const registerTitle = useCallback((id: string) => {
    setTitleIds((prev) => [...prev, id]);
    return () =>
      setTitleIds((prev) => {
        const idx = prev.indexOf(id);
        return idx < 0 ? prev : [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });
  }, []);

  const registerDescription = useCallback((id: string) => {
    setDescriptionIds((prev) => [...prev, id]);
    return () =>
      setDescriptionIds((prev) => {
        const idx = prev.indexOf(id);
        return idx < 0 ? prev : [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });
  }, []);

  const registeredTitleId = titleIds[0];
  const registeredDescriptionId = descriptionIds[0];

  const value = useMemo<DialogContextValue>(
    () => ({
      open,
      close,
      titleId,
      descriptionId,
      registeredTitleId,
      registeredDescriptionId,
      registerTitle,
      registerDescription,
    }),
    [
      open,
      close,
      titleId,
      descriptionId,
      registeredTitleId,
      registeredDescriptionId,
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
  const { open, close, titleId, descriptionId, registeredTitleId, registeredDescriptionId } =
    useDialogContext();
  const panelRef = useRef<HTMLDivElement>(null);
  const refCleanup = useRef<(() => void) | null>(null);
  const { onKeyDown: onPanelKeyDown } = useDialogLayer(open, panelRef, close);

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      if (node === null) {
        panelRef.current = null;
        refCleanup.current?.();
        refCleanup.current = null;
        return;
      }
      panelRef.current = node;
      if (typeof externalRef === "function") {
        const cleanup = externalRef(node);
        refCleanup.current =
          typeof cleanup === "function"
            ? cleanup
            : () => {
                externalRef(null);
              };
      } else if (externalRef !== undefined && externalRef !== null) {
        (externalRef as { current: HTMLDivElement | null }).current = node;
        refCleanup.current = () => {
          (externalRef as { current: HTMLDivElement | null }).current = null;
        };
      } else {
        refCleanup.current = null;
      }
      return () => {
        panelRef.current = null;
        refCleanup.current?.();
        refCleanup.current = null;
      };
    },
    [externalRef],
  );

  const staticTitle = findScopedElement<{ id?: string }>(
    children,
    DialogTitle as (props: never) => ReactNode,
    dialogBoundaryTypes,
  );
  const staticDescription = findScopedElement<{ id?: string }>(
    children,
    DialogDescription as (props: never) => ReactNode,
    dialogBoundaryTypes,
  );
  const effectiveTitleId =
    registeredTitleId ?? (staticTitle !== null ? (staticTitle.props.id ?? titleId) : undefined);
  const effectiveDescriptionId =
    registeredDescriptionId ??
    (staticDescription !== null ? (staticDescription.props.id ?? descriptionId) : undefined);

  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const resolvedAriaLabelledBy =
    ariaLabelledByAttr ?? (resolvedAriaLabel === undefined ? effectiveTitleId : undefined);
  const resolvedAriaDescribedBy = ariaDescribedByAttr ?? effectiveDescriptionId;

  const baseClass = `ui-glass anim-pop w-full ${widthClass ?? "sm:max-w-md"} ${
    fullScreenOnPhone
      ? "flex h-[calc(100dvh-var(--window-band-height,0px))] flex-col pt-[env(safe-area-inset-top)] sm:pt-0"
      : "rounded-t-lg"
  } border border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-xl sm:rounded-lg sm:pb-0`;

  return bodyPortal(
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

export interface DialogTitleProps extends Omit<HTMLAttributes<HTMLHeadingElement>, "children"> {
  children?: ReactNode;
  /** Semantic explanation disclosed behind a "?" immediately beside the title. */
  info?: ReactNode;
  /** Explicit accessible subject for `info` when `children` is not a plain string. */
  infoLabel?: string;
  className?: string;
}

export function DialogTitle({
  children,
  info,
  infoLabel,
  id: idProp,
  className,
  ...rest
}: DialogTitleProps) {
  const { titleId, registerTitle } = useDialogContext();
  const resolvedId = idProp ?? titleId;
  useLayoutEffect(() => registerTitle(resolvedId), [registerTitle, resolvedId]);
  const label = infoLabel ?? (typeof children === "string" ? children : undefined);
  const baseClass = `flex min-w-0 items-center ${ICON_GAP.row} text-base font-semibold`;
  return (
    <h2 id={resolvedId} className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
      {info !== undefined && <InfoPopover label={label}>{info}</InfoPopover>}
    </h2>
  );
}

export function DialogDescription({
  children,
  id: idProp,
  className,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  const { descriptionId, registerDescription } = useDialogContext();
  const resolvedId = idProp ?? descriptionId;
  useLayoutEffect(() => registerDescription(resolvedId), [registerDescription, resolvedId]);
  const baseClass = "mt-1 text-xs text-fg-muted";
  return (
    <p id={resolvedId} className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </p>
  );
}

dialogBoundaryTypes.add(Dialog);
dialogBoundaryTypes.add(DialogContent);

export function DialogBody({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "max-h-[70vh] overflow-y-auto px-4 py-4";
  return (
    <div
      data-slot="body"
      data-dialog-body=""
      className={className ? cn(baseClass, className) : baseClass}
      {...rest}
    >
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
