/**
 * The rows of the settings pages: `SettingsCard`, a heading over one card, and the rows in it
 * (`SettingsRow` with any control, and the ready ones with a switch, a select or a link). A row has
 * an icon in a soft tile, its name with what it means under it, and its control at the end. A row
 * or a card named by `anchor` is where a search result or a link lands
 * (`/settings/<category>#<anchor>`, settings-anchor.ts).
 *
 * A control that applies on the spot draws no Save; a typed form has one (`SettingsFormFooter`).
 */
import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "react-router";
import { ControlIcon, S } from "@prismshadow/penguin-web/internal";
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
  ItemNext,
  ItemTitle,
  ConfirmDialog as KitConfirmDialog,
  type KindColor,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  buttonVariants,
  cn,
} from "@prismshadow/penguin-kit";
import type { KubaiIconComponent } from "kubai-icons-react";

export * from "./page-icons";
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

/**
 * The row's mark: its line icon in a soft tile, or the caller's own (a plugin's icon, an avatar),
 * which has its own shape and stands on the card itself.
 */
export function RowMedia({
  icon,
  color,
  tile,
  media,
}: {
  icon?: RowIcon | undefined;
  color?: KindColor | undefined;
  /** What stands in the soft tile where it is no line icon: the dot of a state. */
  tile?: ReactNode;
  media?: ReactNode;
}) {
  if (shown(media))
    return (
      <ItemMedia variant="icon" className="bg-transparent">
        {media}
      </ItemMedia>
    );
  if (icon === undefined && !shown(tile)) return null;
  return (
    <ItemMedia variant="icon" color={color}>
      {icon ? <ControlIcon icon={icon} /> : tile}
    </ItemMedia>
  );
}

/** The ids of a row's description, status and error, which its control is described by. */
function rowLineIds(base: string) {
  return { description: `${base}-description`, status: `${base}-status`, error: `${base}-error` };
}

/** `aria-describedby` for a row's control: whichever of its lines are on screen, in order. */
export function rowDescribedBy(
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
  rowId: givenRowId,
  icon,
  label,
  labelFor,
  labelId,
  info,
  subject,
  description,
  status,
  error,
  anchor,
  disabled,
  tile,
  media,
  beside,
  className,
  descriptionClassName,
  actionsClassName,
  children,
}: {
  /**
   * The base of the ids of the row's lines (`<rowId>-description`, `-status`, `-error`), for a
   * control the caller draws itself; generated when omitted.
   */
  rowId?: string;
  icon?: RowIcon;
  label: ReactNode;
  labelFor?: string;
  labelId?: string;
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
  /** What stands in the icon's tile where it is no line icon: the dot of a state. */
  tile?: ReactNode;
  /** A mark of the row's own in place of the line icon (an avatar, a plugin's icon). */
  media?: ReactNode;
  /** Its control is one short button: it stays at the row's end in a narrow card too. */
  beside?: boolean;
  className?: string;
  descriptionClassName?: string;
  /** Where the control stands, in place of the usual room beside the text. */
  actionsClassName?: string;
  /** The control; a function receives the `aria-describedby` that names the row's lines. */
  children?: ReactNode | ((describedBy: string | undefined) => ReactNode);
}) {
  const fallbackRowId = useId();
  const rowId = givenRowId ?? fallbackRowId;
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
      <span {...(labelId !== undefined ? { id: labelId } : {})} className="min-w-0 text-pretty">
        {label}
      </span>
    );
  return (
    <Item
      size="sm"
      data-settings-anchor={anchor}
      data-disabled={disabled || undefined}
      className={cn("scroll-mt-6", className)}
    >
      <RowMedia icon={icon} tile={tile} media={media} />
      <ItemContent>
        <ItemTitle className="gap-1 font-normal">
          {name}
          {shown(info) && (
            <InfoPopover {...(subject !== undefined ? { subject } : {})}>{info}</InfoPopover>
          )}
        </ItemTitle>
        {shown(description) && (
          <ItemDescription id={ids.description} className={descriptionClassName}>
            {description}
          </ItemDescription>
        )}
        {shown(status) && <ItemDescription id={ids.status}>{status}</ItemDescription>}
        <FieldError id={ids.error} className="scroll-my-6 text-xs text-balance break-keep">
          {error}
        </FieldError>
      </ItemContent>
      {control !== undefined && control !== null && (
        <ItemActions
          beside={beside}
          className={cn(
            actionsClassName ?? [BESIDE_TEXT, (icon ?? media) !== undefined && UNDER_TEXT],
          )}
        >
          {control}
        </ItemActions>
      )}
    </Item>
  );
}

/** A row that is on its way, as tall as the row will be. */
export function SettingsRowSkeleton() {
  return (
    <Item aria-hidden size="sm">
      <ItemMedia>
        <Skeleton className="size-8 rounded-lg" />
      </ItemMedia>
      <ItemContent className="gap-1.5">
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-3 w-56 max-w-full" />
      </ItemContent>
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

/** A choice among labelled options, which commits on choice. */
export function SettingsSelectRow<T extends string>({
  id,
  value,
  options,
  onChange,
  ...row
}: OwnRowProps & {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (next: T) => void;
}) {
  const fallbackId = useId();
  const selectId = id ?? fallbackId;
  return (
    <SettingsRow {...row} labelFor={selectId}>
      {(describedBy) => (
        <ChoiceSelect
          id={selectId}
          variant="plain"
          aria-label={row.label}
          aria-describedby={describedBy}
          value={value}
          options={options}
          onChange={onChange}
          disabled={row.disabled}
          // Choices still on their way: the row keeps the room, and the picker is drawn with its value.
          className={options.length === 0 ? "invisible" : undefined}
        />
      )}
    </SettingsRow>
  );
}

/**
 * A row that opens a sub-page or another screen. The whole row is the link; at its end a value, then
 * "Configure" (`action` names another verb) in a button's shape, or with `chevron` an arrow, for a
 * page of many such rows.
 */
export function SettingsLinkRow({
  icon,
  color,
  label,
  to,
  value,
  action,
  chevron = false,
  media,
  description,
  anchor,
  ariaLabel,
}: {
  icon?: RowIcon;
  /** The kind of thing it leads to, where the rows of a page are of several. */
  color?: KindColor;
  label: ReactNode;
  to: string;
  value?: ReactNode;
  /** The button's word; "Configure" when omitted. */
  action?: string;
  /** An arrow in place of the button. */
  chevron?: boolean;
  media?: ReactNode;
  description?: ReactNode;
  anchor?: string;
  ariaLabel?: string;
}) {
  return (
    <Item
      size="sm"
      render={<Link to={to} aria-label={ariaLabel} />}
      data-settings-anchor={anchor}
      className="group/link scroll-mt-6 text-start"
    >
      <RowMedia icon={icon} color={color} media={media} />
      <ItemContent>
        <ItemTitle className="font-normal">
          <span className="min-w-0 text-pretty">{label}</span>
        </ItemTitle>
        {shown(description) && <ItemDescription>{description}</ItemDescription>}
      </ItemContent>
      {chevron ? (
        <ItemNext>{value}</ItemNext>
      ) : (
        <ItemActions>
          {shown(value) && <span className="text-sm text-muted-foreground">{value}</span>}
          <span aria-hidden className={buttonVariants({ variant: "secondary", size: "sm" })}>
            {action ?? S.settingsPage.configure}
          </span>
        </ItemActions>
      )}
    </Item>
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

/** Sentences joined into one paragraph: a space after a Latin one, none after a full-width one. */
export function sentences(...parts: ReadonlyArray<string | undefined | false>): string {
  return parts
    .filter((p): p is string => typeof p === "string" && p !== "")
    .reduce(
      (text, part) =>
        text === "" ? part : /[　-〿＀-￯]$/.test(text) ? text + part : `${text} ${part}`,
      "",
    );
}
