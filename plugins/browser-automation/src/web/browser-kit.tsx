/**
 * Pieces the browser's settings pages and dialogs share, in the kit's own parts (the same
 * composition as the Settings pages' `ConfirmDialog` and `SwitchField`, which a plugin cannot
 * import from the Web App):
 *
 * - `ConfirmDialog`: the kit AlertDialog every consequential action goes through; the action runs
 *   only from its `onConfirm`. Cancel, Esc and a press outside go to `onClose`; while `busy`, the
 *   confirm waits with a spinner and nothing closes it.
 * - `SettingRow`: one setting as a row of the Settings route's inset card (the same composition as
 *   its `SettingsRow`): a line icon in a soft tile, the name with what it means under it, and the
 *   control at the end.
 * - `SwitchRow`: that row with a Switch, committing when flipped.
 */
import { useId, type ReactNode } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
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

/** A row's icon: a Kubai line drawing in the row's soft tile, at the nav icons' 18/16 scale. */
function RowIcon({ icon: Icon }: { icon: KubaiIconComponent }) {
  return (
    <ItemMedia variant="icon">
      <Icon
        aria-hidden
        size={18}
        strokeWidth={1.75 / (18 / 16)}
        style={{ margin: -1 }}
        trigger="none"
      />
    </ItemMedia>
  );
}

/**
 * One setting as a row of an inset card: its icon, its name (naming the control by `labelFor`, or
 * a group by `labelId`), what it means under the name, and the control at the end edge.
 */
export function SettingRow({
  icon,
  label,
  labelFor,
  labelId,
  descriptionId,
  description,
  anchor,
  disabled,
  children,
}: {
  icon: KubaiIconComponent;
  label: string;
  labelFor?: string;
  labelId?: string;
  /** The description's id, for a control described by it (`aria-describedby`). */
  descriptionId?: string;
  description?: ReactNode;
  anchor?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Item
      size="sm"
      data-settings-anchor={anchor}
      data-disabled={disabled || undefined}
      className={disabled ? "*:data-[slot=item-content]:opacity-50" : undefined}
    >
      <RowIcon icon={icon} />
      <ItemContent>
        <ItemTitle className="font-normal">
          {labelFor !== undefined ? (
            <label htmlFor={labelFor} className="min-w-0 text-pretty">
              {label}
            </label>
          ) : (
            <span
              {...(labelId !== undefined ? { id: labelId } : {})}
              className="min-w-0 text-pretty"
            >
              {label}
            </span>
          )}
        </ItemTitle>
        {description !== undefined && description !== null && (
          <ItemDescription {...(descriptionId !== undefined ? { id: descriptionId } : {})}>
            {description}
          </ItemDescription>
        )}
      </ItemContent>
      <ItemActions>{children}</ItemActions>
    </Item>
  );
}

/** An on/off setting: the row and its Switch, which commits when flipped. */
export function SwitchRow({
  icon,
  label,
  description,
  checked,
  onChange,
  disabled,
  anchor,
}: {
  icon: KubaiIconComponent;
  label: string;
  /** What turning it on does, under the name (the owner's 2026-12-22 ruling for Settings rows). */
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  anchor?: string;
}) {
  const id = useId();
  const described = description !== undefined && description !== null;
  return (
    <SettingRow
      icon={icon}
      label={label}
      labelFor={id}
      descriptionId={`${id}-description`}
      description={description}
      {...(anchor !== undefined ? { anchor } : {})}
      {...(disabled !== undefined ? { disabled } : {})}
    >
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        disabled={disabled}
        aria-label={label}
        {...(described ? { "aria-describedby": `${id}-description` } : {})}
      />
    </SettingRow>
  );
}
