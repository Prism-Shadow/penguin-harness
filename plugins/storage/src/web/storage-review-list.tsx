/**
 * The review list both Storage reviews show: what is about to be removed, laid out to be checked
 * before anything goes. The review acts on the choice and counts it in its foot; the list only
 * shows it and changes it.
 *
 * - A card per group. Over it: its name, how many items and their size together, what removing them
 *   costs where that is worth a line, and Select all at the end (Deselect all once every item that
 *   can be chosen is). An empty group is not drawn.
 * - A row per thing, the whole row its checkbox's label: the box, the title with its marks
 *   (`trail`), where it lives and when it was last used under it, and its size at the end.
 * - An item that cannot be chosen keeps its row with its box disabled; the box's tooltip says why.
 *   Select all passes it by, and it is never in the choice handed back.
 * - An item set apart (`apart`) is ticked by itself only: Select all passes it by, Deselect all does
 *   not.
 */
import type { ReactNode } from "react";
import {
  Button,
  Checkbox,
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupLabel,
  Item,
  ItemContent,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
} from "@prismshadow/penguin-kit";
import { S } from "./strings";

/** One thing the review may remove. */
export interface ReviewItem {
  key: string;
  title: string;
  /** Marks right after the title: a state badge, a running mark. */
  trail?: ReactNode;
  /** Where the item lives ("Project › Agent"). */
  meta?: string;
  /** When it was last used, as printed ("3 days ago"), with the exact time behind it. */
  time?: string;
  timeTitle?: string;
  /** Its size as printed ("1.2 GB"). */
  value: string;
  /** Select all passes it by; it can be ticked by itself. */
  apart?: boolean;
  disabled?: boolean;
  /** Why it cannot be chosen, on its box's tooltip. */
  disabledReason?: string;
}

/** A run of items under one heading. */
export interface ReviewGroup {
  key: string;
  label: string;
  /** One line under the heading: what removing these items costs. */
  note?: string;
  /** The group's size together, as printed. */
  total?: string;
  /** What its Select all says, where that is more than "Select all". */
  selectAll?: string;
  items: readonly ReviewItem[];
}

/** What the group's Select all chooses. */
const choosable = (group: ReviewGroup): string[] =>
  group.items.flatMap((item) => (item.disabled === true || item.apart === true ? [] : [item.key]));

function groupChosen(group: ReviewGroup, selected: ReadonlySet<string>): boolean {
  const keys = choosable(group);
  return keys.length > 0 && keys.every((key) => selected.has(key));
}

export function ReviewList({
  groups,
  selected,
  onChange,
}: {
  groups: readonly ReviewGroup[];
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
}) {
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  const toggleGroup = (group: ReviewGroup) => {
    const next = new Set(selected);
    const all = groupChosen(group, selected);
    if (all) for (const item of group.items) next.delete(item.key);
    else for (const key of choosable(group)) next.add(key);
    onChange(next);
  };
  return (
    <div className="flex flex-col gap-6">
      {groups
        .filter((group) => group.items.length > 0)
        .map((group) => (
          <InsetGroup key={group.key}>
            <div className="flex items-end justify-between gap-2 pe-2">
              <div className="flex min-w-0 flex-col gap-1">
                <InsetGroupLabel>{group.label}</InsetGroupLabel>
                <InsetGroupDescription className="tabular-nums">
                  {group.total === undefined
                    ? S.storage.count(group.items.length)
                    : `${S.storage.count(group.items.length)} · ${group.total}`}
                </InsetGroupDescription>
              </div>
              {choosable(group).length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={
                    groupChosen(group, selected)
                      ? S.storage.deselectAllOf(group.label)
                      : (group.selectAll ?? S.storage.selectAllOf(group.label))
                  }
                  onClick={() => toggleGroup(group)}
                >
                  {groupChosen(group, selected)
                    ? S.storage.deselectAll
                    : (group.selectAll ?? S.storage.selectAll)}
                </Button>
              )}
            </div>
            {group.note !== undefined && (
              <InsetGroupDescription>{group.note}</InsetGroupDescription>
            )}
            <InsetGroupContent>
              {group.items.map((item) => (
                <ReviewRow
                  key={item.key}
                  item={item}
                  chosen={item.disabled !== true && selected.has(item.key)}
                  onToggle={() => toggle(item.key)}
                />
              ))}
            </InsetGroupContent>
          </InsetGroup>
        ))}
    </div>
  );
}

function ReviewRow({
  item,
  chosen,
  onToggle,
}: {
  item: ReviewItem;
  chosen: boolean;
  onToggle: () => void;
}) {
  const disabled = item.disabled === true;
  const box = (
    <Checkbox
      checked={chosen}
      disabled={disabled}
      onCheckedChange={onToggle}
      aria-label={S.storage.select(item.title)}
    />
  );
  return (
    // The row is the box's label, so a press anywhere on it toggles the box.
    <Item size="sm" render={<label />}>
      <ItemMedia>
        {item.disabledReason !== undefined ? (
          <Tooltip>
            {/* A disabled box hears no pointer, so its reason hangs on a wrapper. */}
            <TooltipTrigger render={<span className="inline-flex" />}>{box}</TooltipTrigger>
            <TooltipContent>{item.disabledReason}</TooltipContent>
          </Tooltip>
        ) : (
          box
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        {/* The title wraps rather than cuts: two chats are told apart by their whole names. It
            wraps beside its marks (the badge, the spinner) rather than pushing them to a line of
            their own. In a card too narrow for both (a phone at a large text size) the marks stand
            under it instead, and it takes two lines at most. */}
        <ItemTitle
          className={
            disabled
              ? "w-full min-w-0 flex-nowrap items-baseline text-muted-foreground"
              : "w-full min-w-0 flex-nowrap items-baseline"
          }
        >
          <span className="min-w-0 wrap-anywhere @max-xs:line-clamp-2">{item.title}</span>
          {item.trail !== undefined && (
            <span className="contents @max-xs:hidden">{item.trail}</span>
          )}
        </ItemTitle>
        {/* The marks of a narrow card stand beside the place and the time, or over them. */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {item.trail !== undefined && (
            <span className="hidden items-center gap-1.5 @max-xs:inline-flex">{item.trail}</span>
          )}
          {(item.meta !== undefined || item.time !== undefined) && (
            <MetaLine className="flex-[1_1_7rem]">
              {item.meta !== undefined && (
                <MetaLineItem className="min-w-0 shrink">
                  <Truncate className="min-w-0">{item.meta}</Truncate>
                </MetaLineItem>
              )}
              {item.time !== undefined && (
                <MetaLineItem className="shrink-0 whitespace-nowrap last:shrink-0 last:overflow-visible">
                  {item.timeTitle !== undefined ? (
                    <Tooltip>
                      <TooltipTrigger render={<span />}>{item.time}</TooltipTrigger>
                      <TooltipContent>{item.timeTitle}</TooltipContent>
                    </Tooltip>
                  ) : (
                    item.time
                  )}
                </MetaLineItem>
              )}
            </MetaLine>
          )}
        </div>
      </ItemContent>
      {/* Beside the title at every width: a figure is never a line of its own. */}
      <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{item.value}</span>
    </Item>
  );
}
