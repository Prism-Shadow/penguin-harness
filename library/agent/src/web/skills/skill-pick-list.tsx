/**
 * A checklist of Skills, or of plugins, with a search. Select all and none act on the rows the
 * search leaves. Down and Up walk from the search box through the rows, Enter flips the row, and in
 * the search box the one match that is left.
 */
import { useState, type KeyboardEvent } from "react";
import type { PluginItem, SkillMetadataItem } from "@prismshadow/penguin-library-plugin/types";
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
import {
  PluginIcon,
  S,
  filterSkills,
  localizedShortText,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { SkillIcon } from "./skill-icon-view";

/** One pickable row: a Skill's metadata, or a plugin's, which also names its package. */
export type PickableItem = SkillMetadataItem & Partial<Pick<PluginItem, "package" | "colorIcon">>;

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
              <Item key={s.name} size="xs" render={<label />} className="rounded-md px-2">
                <ItemMedia>
                  {s.package !== undefined ? (
                    <PluginIcon plugin={{ ...s, package: s.package }} size={24} />
                  ) : (
                    <SkillIcon icon={s.icon} size={16} className="text-muted-foreground" />
                  )}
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
