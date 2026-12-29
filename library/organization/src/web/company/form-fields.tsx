/**
 * The fields and the question the organization's dialogs are made of: a text box and a pick-one list,
 * each with its label, its "?" and the line under it, which an error takes the place of; and the
 * yes-or-no question over a page or a dialog.
 */
import { useId, type ReactNode } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";

interface FieldBase {
  label: string;
  /** What stands behind the "?" after the label. */
  info?: ReactNode;
  description?: ReactNode;
  /** What is wrong with the value; stands where the description did. */
  error?: ReactNode;
  /** The control's own `required`, for assistive technology; nothing is drawn for it. */
  required?: boolean;
  disabled?: boolean;
  placeholder?: string | undefined;
}

export function TextField({
  id: given,
  label,
  value,
  onChange,
  info,
  description,
  error,
  optional,
  mono = false,
  rows,
  glides = false,
  onEnter,
  ...control
}: FieldBase & {
  /** For a form that focuses its first problem; generated otherwise. */
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Says "(optional)" after the label. */
  optional?: boolean;
  mono?: boolean;
  /** A box of this many rows instead of a one-line one. */
  rows?: number | undefined;
  /** The error opens and closes on its height, for a field with no description. */
  glides?: boolean;
  onEnter?: () => void;
  maxLength?: number;
  autoFocus?: boolean;
}) {
  const own = useId();
  const id = given ?? own;
  const under = `${id}-under`;
  const invalid = error !== undefined && error !== null && error !== false;
  const common = {
    ...control,
    id,
    value,
    autoComplete: "off",
    "data-1p-ignore": true,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid || description !== undefined ? under : undefined,
    className: mono ? "font-mono" : undefined,
  };
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} info={info} optional={optional}>
        {label}
      </FieldLabel>
      {rows !== undefined ? (
        <Textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input
          {...common}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || onEnter === undefined) return;
            e.preventDefault();
            onEnter();
          }}
        />
      )}
      {invalid || glides ? (
        <FieldError id={under}>{error}</FieldError>
      ) : (
        description !== undefined && <FieldDescription id={under}>{description}</FieldDescription>
      )}
    </Field>
  );
}

/** A pick-one list, as wide as the form; "" is nothing chosen. */
export function SelectField<T extends string>({
  label,
  value,
  items,
  onChange,
  info,
  description,
  error,
  required = false,
  disabled,
  placeholder,
}: FieldBase & {
  value: T;
  items: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  const under = `${id}-under`;
  const invalid = error !== undefined;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} info={info}>
        {label}
      </FieldLabel>
      <Select
        items={items}
        value={value === "" ? null : value}
        required={required}
        disabled={disabled}
        onValueChange={(next) => {
          if (next !== null) onChange(next as T);
        }}
      >
        <SelectTrigger
          id={id}
          aria-required={required || undefined}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid || description !== undefined ? under : undefined}
          className="w-full"
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!invalid && description !== undefined ? (
        <FieldDescription id={under}>{description}</FieldDescription>
      ) : (
        <FieldError id={under}>{error}</FieldError>
      )}
    </Field>
  );
}

/** A yes-or-no question: Cancel and Esc close it, except while the action runs. */
export function ConfirmDialog({
  open,
  title,
  confirmLabel,
  busy = false,
  destructive = false,
  onClose,
  onConfirm,
  children,
}: {
  open: boolean;
  title: string;
  confirmLabel: string;
  busy?: boolean;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
}) {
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
          <AlertDialogDescription>{children}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy && <Spinner />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
