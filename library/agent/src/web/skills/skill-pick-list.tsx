/**
 * The multi-select skill panel body, shared by every surface that picks several skills at once:
 * the composer's skills dropdown and the Agent create dialog's two seed pickers. It owns the
 * search box, the scroll cap and the checklist — an `ItemGroup` of rows, each a label around a
 * kit `Checkbox`, so clicking a row toggles it and the panel stays open — so the hosts differ only
 * in their trigger and in whether they offer the bulk controls.
 *
 * A row is a Skill's metadata. The create dialog's library picker lists plugins, whose manifest
 * carries the same fields (name, descriptions, icon, version), so a plugin is a row too. A row's
 * icon is its plugin's — an installed skill carries the icon of the plugin it came from — and a
 * row without one draws its kind's glyph: the book, unless the host names another
 * (`fallbackIcon`, the puzzle piece for plugin rows).
 *
 * `onSelectAll` / `onSelectNone` render the bulk row, and both receive the names **currently
 * matching the search box**. With an empty query that is the whole list, which is the common
 * case; with a query typed, acting on the filtered set is the only reading that matches what the
 * user can see.
 *
 * The keyboard walks it: Down and Up go from the search box through the rows and back, Enter and
 * Space flip the row they are on, and Enter in the search box flips the one match that is left.
 */
import { useState, type KeyboardEvent } from "react";
import type { SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  Checkbox,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  SearchInput,
} from "@prismshadow/penguin-kit";
import { S, filterSkills, localizedShortText, useLocale } from "@prismshadow/penguin-web/internal";
import { SkillIcon, type SkillFallback } from "./skill-icon-view";

/** One pickable row: a Skill's metadata, plus the mark to draw when it carries no icon (the book when absent). */
export type PickableItem = SkillMetadataItem & { fallbackIcon?: SkillFallback };

export function SkillPickList({
  skills,
  selected,
  onToggle,
  onSelectAll,
  onSelectNone,
  emptyHint,
  searchPlaceholder,
  noMatchHint,
}: {
  skills: PickableItem[];
  /** Selected skill names. */
  selected: string[];
  onToggle: (name: string) => void;
  /** Given the names matching the current query; omit (with onSelectNone) to hide the bulk row. */
  onSelectAll?: (names: string[]) => void;
  onSelectNone?: (names: string[]) => void;
  /** Shown in place of the list when there is nothing to pick from at all. */
  emptyHint: string;
  /** The search box's placeholder and accessible name; "search skills" unless the rows are something else. */
  searchPlaceholder?: string;
  /** Shown when the search matches nothing; "no matching skills" unless the rows are something else. */
  noMatchHint?: string;
}) {
  const { locale } = useLocale();
  const [query, setQuery] = useState("");
  const filtered = filterSkills(skills, locale, query);
  const bulk = onSelectAll !== undefined && onSelectNone !== undefined;
  const searchLabel = searchPlaceholder ?? S.chat.skillsSearchPlaceholder;
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return;
    const from = event.target as HTMLElement;
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-slot="checkbox"]')];
    const at = rows.indexOf(from);
    const search = event.currentTarget.querySelector("input");
    if (at < 0 && from !== search) return;
    if (event.key === "ArrowDown") rows[at + 1]?.focus();
    else if (event.key === "ArrowUp" && at >= 0) (at === 0 ? search : rows[at - 1])?.focus();
    else if (event.key === "Enter")
      (at < 0 && rows.length > 1 ? undefined : rows[Math.max(at, 0)])?.click();
    else return;
    event.preventDefault();
  };
  return (
    <div className="flex min-w-0 flex-col" onKeyDown={walk}>
      {/* Quick search: filters by skill name and localized description */}
      <div className="p-1">
        <SearchInput
          autoFocus
          value={query}
          onValueChange={setQuery}
          placeholder={searchLabel}
          aria-label={searchLabel}
        />
      </div>
      {bulk && skills.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b px-2 pb-1">
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {S.skills.selectedCount(selected.length)}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onSelectAll(filtered.map((s) => s.name))}
            >
              {S.skills.selectAll}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => onSelectNone(filtered.map((s) => s.name))}
            >
              {S.skills.selectNone}
            </Button>
          </span>
        </div>
      )}
      <div className="max-h-56 overflow-y-auto py-1">
        {skills.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">{emptyHint}</p>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-1.5 text-sm text-muted-foreground">
            {noMatchHint ?? S.chat.skillsNoMatch}
          </p>
        ) : (
          // A checklist: each row is a label around its checkbox, so a press anywhere on the row
          // flips the pick, and the panel stays open.
          <ItemGroup>
            {filtered.map((s) => (
              <Item
                key={s.name}
                size="xs"
                render={<label />}
                className="cursor-pointer rounded-md px-2 hover:bg-accent has-focus-visible:bg-accent"
              >
                <ItemMedia>
                  {/* Each row's icon (an image the server serves), else the kind's mark. */}
                  <SkillIcon
                    icon={s.icon}
                    fallback={s.fallbackIcon}
                    size={16}
                    className="text-muted-foreground"
                  />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle className="font-mono">{s.name}</ItemTitle>
                  <ItemDescription className="line-clamp-1">
                    {localizedShortText(locale, s)}
                  </ItemDescription>
                </ItemContent>
                <Checkbox
                  checked={selected.includes(s.name)}
                  onCheckedChange={() => onToggle(s.name)}
                />
              </Item>
            ))}
          </ItemGroup>
        )}
      </div>
    </div>
  );
}
