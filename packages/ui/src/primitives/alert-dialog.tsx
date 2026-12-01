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
import { Dialog, DialogBody, DialogContent, useOptionalDialogContext } from "./dialog";

export type AlertDialogTone = "danger" | "primary";

interface AlertDialogContentContextValue {
  tone: AlertDialogTone;
  glyph?: string;
}

const AlertDialogContentContext = createContext<AlertDialogContentContextValue>({
  tone: "danger",
});

function ToneMark({ tone, glyph: own }: { tone: AlertDialogTone; glyph?: string }) {
  const glyph = own ?? (tone === "danger" ? ICONS.triangleAlert : ICONS.penLine);
  return (
    <span
      aria-hidden
      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-line-muted ${
        tone === "danger" ? "text-tone-danger-fg" : "text-tone-neutral-fg"
      }`}
    >
      <GlyphIcon d={glyph} size={ICON_SIZE.sectionMark} />
    </span>
  );
}

export interface AlertDialogProps {
  open: boolean;
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
  children?: ReactNode;
}

export function AlertDialog({ open, onClose, onOpenChange, children }: AlertDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} onOpenChange={onOpenChange}>
      {children}
    </Dialog>
  );
}

export interface AlertDialogContentProps {
  /** Accessible dialog name (`aria-label` on the compact headerless card). */
  title: string;
  /** Leading mark and default action tone: `"danger"` for deletions, `"primary"` for overwrites. */
  tone?: AlertDialogTone;
  /** Optional `ICONS` path overriding the default warning triangle or pen-line mark. */
  glyph?: string;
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
  return (
    <div className={`flex items-start gap-3${className ? ` ${className}` : ""}`} {...rest}>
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
  return (
    <p className={`text-sm font-medium text-fg${className ? ` ${className}` : ""}`} {...rest}>
      {children}
    </p>
  );
}

export function AlertDialogDescription({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`text-sm text-fg${className ? ` ${className}` : ""}`} {...rest}>
      {children}
    </div>
  );
}

export function AlertDialogFooter({
  children,
  className,
  ...rest
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`mt-4 flex flex-wrap justify-end gap-2${className ? ` ${className}` : ""}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export type AlertDialogCancelProps = Omit<ButtonProps, "size">;

export function AlertDialogCancel({ onClick, ...rest }: AlertDialogCancelProps) {
  const ctx = useOptionalDialogContext();
  return (
    <Button
      size="sm"
      onClick={
        onClick ??
        (() => {
          ctx?.close();
        })
      }
      {...rest}
    />
  );
}

export type AlertDialogActionProps = Omit<ButtonProps, "size">;

export function AlertDialogAction({ variant, ...rest }: AlertDialogActionProps) {
  const { tone } = useContext(AlertDialogContentContext);
  return <Button size="sm" variant={variant ?? tone} {...rest} />;
}
