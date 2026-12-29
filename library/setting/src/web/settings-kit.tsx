/**
 * The rows of the settings pages: `SettingsCard`, a heading over one card, and the rows in it
 * (`SettingsRow` with any control, and the ready one with a switch). A row has
 * an icon in a soft tile, its name with what it means under it, and its control at the end. A row
 * or a card named by `anchor` is where a search result or a link lands
 * (`/settings/<category>#<anchor>`, settings-anchor.ts).
 *
 * A control that applies on the spot draws no Save; a typed form has one (`SettingsFormFooter`).
 */
import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { ControlIcon } from "@prismshadow/penguin-web/internal";
import {
  Button,
  FieldError,
  InfoPopover,
  InsetGroup,
  InsetGroupAction,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupFooter,
  InsetGroupFootnote,
  InsetGroupHeader,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  ConfirmDialog as KitConfirmDialog,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";

export * from "./paged-dialog";

/**
 * Asks before a consequential action, which runs only from its confirm button. A dialog that was
 * never opened is not mounted: a page of settings has many.
 */
export function ConfirmDialog({
  open,
  tone = "danger",
  children,
  ...props
}: Pick<
  ComponentProps<typeof KitConfirmDialog>,
  "title" | "confirmLabel" | "cancelLabel" | "confirmDisabled" | "busy" | "className"
> & {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** `danger` for what cannot be undone, `default` for a consequential but reversible step. */
  tone?: "danger" | "default";
  /** The body: a sentence, or the lines and controls the answer depends on. */
  children?: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  if (!mounted) return null;
  const sentence = typeof children === "string";
  return (
    <KitConfirmDialog
      open={open}
      onOpenChangeComplete={(shown) => {
        if (!shown && !open) setMounted(false);
      }}
      variant={tone === "danger" ? "destructive" : "default"}
      description={sentence ? children : undefined}
      {...props}
    >
      {sentence ? undefined : children}
    </KitConfirmDialog>
  );
}

/**
 * A select over a short list of labelled choices; `onChange` gets only values the list holds. The
 * height of the inputs beside it, or `size="sm"` in a toolbar; `variant="plain"` is a row's compact
 * trigger, with no edge.
 */
export function ChoiceSelect<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  ...trigger
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
  "aria-label": string;
  disabled?: boolean | undefined;
} & Pick<
  ComponentProps<typeof SelectTrigger>,
  "aria-describedby" | "size" | "variant" | "className" | "id"
>) {
  return (
    <Select
      items={options}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const hit = options.find((option) => option.value === next);
        if (hit !== undefined) onChange(hit.value);
      }}
    >
      <SelectTrigger className={cn("min-w-0", className)} {...trigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** An icon-only button whose name is its tooltip too. */
export function IconAction({
  label,
  children,
  ...button
}: { label: string; children: ReactNode } & Pick<
  ComponentProps<typeof Button>,
  "onClick" | "disabled" | "variant" | "size" | "className"
>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={label} {...button} />}
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

const shown = (node: ReactNode) => node !== undefined && node !== null && node !== false;

/** A heading and its line over one card of rows, with a form's footer in it and a footnote under it. */
export function SettingsCard({
  anchor,
  title,
  description,
  action,
  footnote,
  footer,
  className,
  contentClassName,
  children,
}: {
  anchor?: string;
  title?: ReactNode;
  description?: ReactNode;
  /** At the right of the heading: what adds a row to the card, small buttons. */
  action?: ReactNode;
  footnote?: ReactNode;
  footer?: ReactNode;
  className?: string;
  /** The card's own, around its rows. */
  contentClassName?: string;
  children: ReactNode;
}) {
  const heading = (
    <>
      {shown(title) && <InsetGroupLabel>{title}</InsetGroupLabel>}
      {shown(description) && <InsetGroupDescription>{description}</InsetGroupDescription>}
    </>
  );
  return (
    <InsetGroup className={cn("scroll-mt-6", className)}>
      {shown(action) ? (
        <InsetGroupHeader>
          <div>{heading}</div>
          <InsetGroupAction>{action}</InsetGroupAction>
        </InsetGroupHeader>
      ) : (
        heading
      )}
      <InsetGroupContent data-settings-anchor={anchor} className={contentClassName}>
        {children}
        {footer}
      </InsetGroupContent>
      {shown(footnote) && <InsetGroupFootnote>{footnote}</InsetGroupFootnote>}
    </InsetGroup>
  );
}

/** A Kubai line drawing (`kubai-icons-react/line`). */
export type RowIcon = KubaiIconComponent;

/** The ids of a row's description, status and error, which its control is described by. */
function rowLineIds(base: string) {
  return { description: `${base}-description`, status: `${base}-status`, error: `${base}-error` };
}

/** `aria-describedby` for a row's control: whichever of its lines are on screen, in order. */
function rowDescribedBy(
  base: string,
  lines: { description?: ReactNode; status?: ReactNode; error?: ReactNode },
): string | undefined {
  const ids = rowLineIds(base);
  const on = (["description", "status", "error"] as const).filter((k) => shown(lines[k]));
  return on.length === 0 ? undefined : on.map((k) => ids[k]).join(" ");
}

/**
 * Beside its text (a card of 28rem or more; under that it stands below), a control leaves the text
 * 11rem of what the card's padding, the icon's tile and the gaps leave (22 units): a field gets
 * narrower, a long value or a second button takes another line. A Segmented moves under the text
 * by itself. A typed field (`data-field`) stays under it to 32rem: with less beside the text, its
 * placeholder would be cut.
 */
const BESIDE_TEXT = [
  "@md:not-has-[>:is([data-slot=segmented],[data-field])]:max-w-[calc(100cqi-11rem-var(--spacing)*22)]",
  "@lg:has-[>[data-field]]:max-w-[calc(100cqi-11rem-var(--spacing)*22)]",
  "@max-lg:has-[>[data-field]]:basis-full",
].join(" ");
/** Under the text of a row with a tile, a typed field starts where the text does. */
const UNDER_TEXT =
  "@max-lg:has-[>[data-field]]:ms-[calc(var(--spacing)*11)] @max-lg:has-[>[data-field]]:max-w-[calc(100%-var(--spacing)*11)]";

export function SettingsRow({
  icon,
  label,
  labelFor,
  info,
  subject,
  description,
  status,
  error,
  anchor,
  disabled,
  children,
}: {
  icon?: RowIcon;
  label: ReactNode;
  labelFor?: string;
  /** What is too long to stand under the name: behind a "?" after it. */
  info?: ReactNode;
  /** What `info` explains, for the "?"'s accessible name, where `label` is no plain text. */
  subject?: string;
  /** What the setting means or changes, under its name. */
  description?: ReactNode;
  /** The setting's current condition (why it is held, what it uses now), after the description. */
  status?: ReactNode;
  error?: ReactNode;
  anchor?: string;
  disabled?: boolean | undefined;
  /** The control; a function receives the `aria-describedby` that names the row's lines. */
  children?: ReactNode | ((describedBy: string | undefined) => ReactNode);
}) {
  const rowId = useId();
  const ids = rowLineIds(rowId);
  const control =
    typeof children === "function"
      ? children(rowDescribedBy(rowId, { description, status, error }))
      : children;
  const name =
    labelFor !== undefined ? (
      <label htmlFor={labelFor} className="min-w-0 text-pretty">
        {label}
      </label>
    ) : (
      <span className="min-w-0 text-pretty">{label}</span>
    );
  return (
    <Item
      size="sm"
      data-settings-anchor={anchor}
      data-disabled={disabled || undefined}
      className="scroll-mt-6"
    >
      {icon !== undefined && (
        <ItemMedia variant="icon">
          <ControlIcon icon={icon} />
        </ItemMedia>
      )}
      <ItemContent>
        <ItemTitle className="gap-1 font-normal">
          {name}
          {shown(info) && (
            <InfoPopover {...(subject !== undefined ? { subject } : {})}>{info}</InfoPopover>
          )}
        </ItemTitle>
        {shown(description) && (
          <ItemDescription id={ids.description}>{description}</ItemDescription>
        )}
        {shown(status) && <ItemDescription id={ids.status}>{status}</ItemDescription>}
        <FieldError id={ids.error} className="scroll-my-6 text-xs text-balance break-keep">
          {error}
        </FieldError>
      </ItemContent>
      {control !== undefined && control !== null && (
        <ItemActions className={cn(BESIDE_TEXT, icon !== undefined && UNDER_TEXT)}>
          {control}
        </ItemActions>
      )}
    </Item>
  );
}

/** What the ready rows hand to their `SettingsRow`. */
type OwnRowProps = {
  /** The control's id, which the label points at; generated when omitted. */
  id?: string;
  label: string;
} & Pick<
  ComponentProps<typeof SettingsRow>,
  "icon" | "description" | "status" | "error" | "disabled" | "anchor"
>;

/** An on/off setting, which commits when flipped. */
export function SettingsSwitchRow({
  id,
  checked,
  onChange,
  ...row
}: OwnRowProps & { checked: boolean; onChange: (checked: boolean) => void }) {
  const fallbackId = useId();
  const switchId = id ?? fallbackId;
  return (
    <SettingsRow {...row} labelFor={switchId}>
      {(describedBy) => (
        <Switch
          id={switchId}
          checked={checked}
          onCheckedChange={(next) => onChange(next)}
          disabled={row.disabled}
          aria-label={row.label}
          aria-describedby={describedBy}
        />
      )}
    </SettingsRow>
  );
}

/** A row holding a whole control of its own (a list, a table, a picker) across the card's width. */
export function SettingsBlock({
  anchor,
  className,
  children,
}: {
  anchor?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-settings-anchor={anchor} className={cn("scroll-mt-6 px-4 py-3", className)}>
      {children}
    </div>
  );
}

/** A typed form's Reset and Save, the card's last row: there while the form has unsaved edits. */
export function SettingsFormFooter({
  dirty,
  busy = false,
  onReset,
  onSave,
  saveLabel,
  resetLabel,
  extra,
  open = false,
}: {
  dirty: boolean;
  busy?: boolean;
  onReset: () => void;
  onSave: () => void;
  saveLabel: string;
  resetLabel: string;
  /** Another action of the form (restore defaults), drawn before Reset. */
  extra?: ReactNode;
  /** Keeps the row open when clean too: while `extra` has something to do. */
  open?: boolean;
}) {
  return (
    <InsetGroupFooter open={open || dirty || busy}>
      {extra}
      <Button size="sm" variant="ghost" disabled={!dirty || busy} onClick={onReset}>
        {resetLabel}
      </Button>
      <Button size="sm" disabled={!dirty || busy} onClick={onSave}>
        {busy && <Spinner />}
        {saveLabel}
      </Button>
    </InsetGroupFooter>
  );
}
