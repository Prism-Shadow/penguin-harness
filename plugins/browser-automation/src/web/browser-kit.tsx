/**
 * Pieces the browser's settings pages and dialogs share, in the kit's own parts (the same
 * composition as the Settings pages' `ConfirmDialog` and `SwitchField`, which a plugin cannot
 * import from the Web App):
 *
 * - `ConfirmDialog`: the kit AlertDialog every consequential action goes through; the action runs
 *   only from its `onConfirm`. Cancel, Esc and a press outside go to `onClose`; while `busy`, the
 *   confirm waits with a spinner and nothing closes it.
 * - `SwitchField`: an on/off setting, a horizontal Field with the Switch at the end, committing
 *   when flipped.
 */
import { useId, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  Spinner,
  Switch,
} from "@prismshadow/penguin-kit";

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
  /** The body: a sentence (the description), or the lines and controls the answer depends on. */
  children?: ReactNode;
}) {
  const sentence = typeof children === "string";
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {sentence && children !== "" && (
            <AlertDialogDescription>{children}</AlertDialogDescription>
          )}
        </AlertDialogHeader>
        {!sentence && children !== undefined && children !== null && (
          <div className="flex flex-col gap-3 text-sm text-pretty text-muted-foreground">
            {children}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel size="sm" disabled={busy}>
            {cancelLabel}
          </AlertDialogCancel>
          <Button
            size="sm"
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

export function SwitchField({
  label,
  description,
  info,
  checked,
  onChange,
  disabled,
  className,
}: {
  label: string;
  /** The row's own classes (its padding as a row of an inset card). */
  className?: string;
  /** A line that stays on screen: a consequence or a state, never what the switch shows. */
  description?: ReactNode;
  /** What the setting means, behind a "?" after the label. */
  info?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal" data-disabled={disabled || undefined} className={className}>
      <FieldContent>
        <FieldLabel htmlFor={id} info={info}>
          {label}
        </FieldLabel>
        {description !== undefined && description !== null && (
          <FieldDescription>{description}</FieldDescription>
        )}
      </FieldContent>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        disabled={disabled}
        aria-label={label}
      />
    </Field>
  );
}
