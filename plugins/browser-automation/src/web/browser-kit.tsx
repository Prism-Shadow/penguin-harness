/**
 * Rows the browser's settings pages and dialogs share: a plugin cannot import the Settings pages'
 * own (`SettingsRow`, `SwitchField`) from the Web App.
 */
import { useId, type ReactNode } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Switch,
} from "@prismshadow/penguin-kit";

/** A row's icon, at the nav icons' 18/16 scale. */
export function RowIcon({ icon: Icon }: { icon: KubaiIconComponent }) {
  return (
    <ItemMedia variant="icon">
      <Icon aria-hidden size={18} strokeWidth={1.75 / (18 / 16)} className="-m-px" trigger="none" />
    </ItemMedia>
  );
}

/** One setting: its icon, its name with what it means under it, and the control at the end. */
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
  /** Names a control; `labelId` names a group. */
  labelFor?: string;
  labelId?: string;
  /** The description's id, for a control described by it (`aria-describedby`). */
  descriptionId?: string;
  description?: ReactNode;
  anchor?: string | undefined;
  disabled?: boolean | undefined;
  children: ReactNode;
}) {
  return (
    <Item size="sm" data-settings-anchor={anchor} data-disabled={disabled || undefined}>
      <RowIcon icon={icon} />
      <ItemContent>
        <ItemTitle className="font-normal">
          {labelFor !== undefined ? (
            <label htmlFor={labelFor} className="min-w-0 text-pretty">
              {label}
            </label>
          ) : (
            <span id={labelId} className="min-w-0 text-pretty">
              {label}
            </span>
          )}
        </ItemTitle>
        {description !== undefined && description !== null && (
          <ItemDescription id={descriptionId}>{description}</ItemDescription>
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
  /** What turning it on does. */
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
      anchor={anchor}
      disabled={disabled}
    >
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={(next) => onChange(next)}
        disabled={disabled}
        aria-label={label}
        aria-describedby={described ? `${id}-description` : undefined}
      />
    </SettingRow>
  );
}
