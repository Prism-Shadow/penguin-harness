/**
 * Compound AlertDialog family (`AlertDialog`, `AlertDialogContent`, `AlertDialogBody`,
 * `AlertDialogHeader`, `AlertDialogTitle`, `AlertDialogDescription`, `AlertDialogFooter`,
 * `AlertDialogCancel`, `AlertDialogAction`).
 *
 * Renders the exact compact headerless confirmation card of `ConfirmModal`: `sm:max-w-sm` width by
 * default, `aria-label={title}` on the dialog panel, the neutral disc `ToneMark` leading the body,
 * and `size="sm"` buttons in a wrapping right-aligned footer row.
 */
import { createContext, useContext } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import { Button } from "../components/actions/button/button";
import type { ButtonProps } from "../components/actions/button/button";
import { GlyphIcon } from "../components/icons/glyph-icon/glyph-icon";
import { ICONS } from "../components/icons/icons";
import { ICON_SIZE } from "../icon-scale";
import { dialogBoundaryTypes } from "./children";
import { cn } from "./cn";
import { Dialog, DialogBody, DialogContent, useDialogContext } from "./dialog";

export type AlertDialogTone = "danger" | "primary";

interface AlertDialogContentContextValue {
  tone: AlertDialogTone;
  glyph?: string | ReactNode;
}

const AlertDialogRootContext = createContext<boolean>(false);

const AlertDialogContentContext = createContext<AlertDialogContentContextValue>({
  tone: "danger",
});

function useAlertDialogRoot(): void {
  useDialogContext();
  if (!useContext(AlertDialogRootContext)) {
    throw new Error("AlertDialog actions must be rendered inside <AlertDialog>.");
  }
}

function ToneMark({ tone, glyph: own }: { tone: AlertDialogTone; glyph?: string | ReactNode }) {
  const fallback = tone === "danger" ? ICONS.triangleAlert : ICONS.penLine;
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-line-muted ${
        tone === "danger" ? "text-tone-danger-fg" : "text-tone-neutral-fg"
      }`}
    >
      {typeof own === "string" || own === undefined ? (
        <GlyphIcon d={own ?? fallback} size={ICON_SIZE.sectionMark} />
      ) : (
        own
      )}
    </span>
  );
}

export interface AlertDialogProps {
  open: boolean;
  /**
   * Called when Escape or the scrim requests dismissal. When provided, `onClose` owns the
   * close decision and `onOpenChange(false)` is NOT called alongside it.
   */
  onClose?: () => void;
  /**
   * Standard controlled open-state callback; `onOpenChange(false)` is invoked on dismissal
   * only when `onClose` is not provided.
   */
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

export function AlertDialog({ open, onClose, onOpenChange, children }: AlertDialogProps) {
  return (
    <AlertDialogRootContext.Provider value={true}>
      <Dialog open={open} onClose={onClose} onOpenChange={onOpenChange}>
        {children}
      </Dialog>
    </AlertDialogRootContext.Provider>
  );
}

export interface AlertDialogContentProps {
  /** Accessible dialog name (`aria-label` on the compact headerless card). */
  title: string;
  /** Leading mark and default action tone: `"danger"` for deletions, `"primary"` for overwrites. */
  tone?: AlertDialogTone;
  /** Optional `ICONS` path or rendered icon node overriding the default warning or pen-line mark. */
  glyph?: string | ReactNode;
  /** Panel width class from `sm:` upward (defaults to `sm:max-w-sm`). */
  widthClass?: string;
  className?: string;
  children?: ReactNode;
}

export function AlertDialogContent({
  title,
  tone = "danger",
  glyph,
  widthClass = "sm:max-w-sm",
  className,
  children,
}: AlertDialogContentProps) {
  return (
    <AlertDialogContentContext.Provider value={{ tone, ...(glyph !== undefined ? { glyph } : {}) }}>
      <DialogContent ariaLabel={title} widthClass={widthClass} className={className}>
        <DialogBody>{children}</DialogBody>
      </DialogContent>
    </AlertDialogContentContext.Provider>
  );
}

export function AlertDialogBody({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const { tone, glyph } = useContext(AlertDialogContentContext);
  const baseClass = "flex items-start gap-3";
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      <ToneMark tone={tone} {...(glyph !== undefined ? { glyph } : {})} />
      <div className="min-w-0 flex-1 pt-1.5">{children}</div>
    </div>
  );
}

export function AlertDialogHeader({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={className} {...rest}>
      {children}
    </div>
  );
}

export function AlertDialogTitle({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLParagraphElement>) {
  const baseClass = "text-sm font-medium text-fg";
  return (
    <p className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </p>
  );
}

export function AlertDialogDescription({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "text-sm text-fg";
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export function AlertDialogFooter({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  const baseClass = "mt-4 flex flex-wrap justify-end gap-2";
  return (
    <div className={className ? cn(baseClass, className) : baseClass} {...rest}>
      {children}
    </div>
  );
}

export type AlertDialogCancelProps = Omit<ButtonProps, "size">;

export function AlertDialogCancel({ onClick, ...rest }: AlertDialogCancelProps) {
  useAlertDialogRoot();
  const ctx = useDialogContext();
  return (
    <Button
      size="sm"
      onClick={
        onClick ??
        (() => {
          ctx.close();
        })
      }
      {...rest}
    />
  );
}

export type AlertDialogActionProps = Omit<ButtonProps, "size">;

export function AlertDialogAction({ variant, ...rest }: AlertDialogActionProps) {
  useAlertDialogRoot();
  const { tone } = useContext(AlertDialogContentContext);
  return <Button size="sm" variant={variant ?? tone} {...rest} />;
}

dialogBoundaryTypes.add(AlertDialog);
dialogBoundaryTypes.add(AlertDialogContent);
