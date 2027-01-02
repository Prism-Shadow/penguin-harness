/**
 * Searchable multi-select skill/plugin panel body. Owns the search box, scroll cap, row chrome,
 * and toggle semantics; callers supply localized hints and bulk-action labels.
 */
import { useState } from "react";
import { ICON_SIZE } from "../../../icon-scale";
import type { ImageIconSource } from "../../icons/image-icon/image-icon";
import { SkillIcon } from "../../icons/skill-icon/skill-icon";
import { MenuItem } from "../../overlays/menu/menu";
import { SearchInput } from "../search-input/search-input";

const bulkActionClass =
  "whitespace-nowrap rounded px-1 py-0.5 text-xs text-fg-muted transition-colors duration-150 " +
  "hover:bg-surface-2 hover:text-fg";

export interface PickableItem {
  name: string;
  description?: string;
  descriptionZh?: string;
  shortDescription?: string;
  shortDescriptionZh?: string;
  icon?: ImageIconSource;
  fallbackIcon?: string;
}

function descriptionOf(item: PickableItem, locale: "en" | "zh"): string {
  if (locale === "zh") {
    return (
      item.shortDescriptionZh ||
      item.descriptionZh ||
      item.shortDescription ||
      item.description ||
      ""
    );
  }
  return (
    item.shortDescription || item.description || item.shortDescriptionZh || item.descriptionZh || ""
  );
}

function matchesQuery(item: PickableItem, locale: "en" | "zh", query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === "") return true;
  if (item.name.toLowerCase().includes(q)) return true;
  return descriptionOf(item, locale).toLowerCase().includes(q);
}

export function SkillPickList({
  skills,
  selected,
  onToggle,
  onSelectAll,
  onSelectNone,
  emptyHint,
  searchPlaceholder = "Search skills…",
  noMatchHint = "No matching skills",
  selectedCountLabel = (n: number) => `${n} selected`,
  selectAllLabel = "Select all",
  selectNoneLabel = "Clear",
  locale = "en",
}: {
  skills: PickableItem[];
  selected: string[];
  onToggle: (name: string) => void;
  onSelectAll?: (names: string[]) => void;
  onSelectNone?: (names: string[]) => void;
  emptyHint: string;
  searchPlaceholder?: string;
  noMatchHint?: string;
  selectedCountLabel?: (count: number) => string;
  selectAllLabel?: string;
  selectNoneLabel?: string;
  locale?: "en" | "zh";
}) {
  const [query, setQuery] = useState("");
  const filtered = skills.filter((item) => matchesQuery(item, locale, query));
  const bulk = onSelectAll !== undefined && onSelectNone !== undefined;
  return (
    <>
      <div className="border-b border-border-subtle px-2 pb-1.5 pt-0.5">
        <SearchInput
          variant="menu"
          autoFocus
          value={query}
          onChange={setQuery}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
        />
      </div>
      {bulk && skills.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-1">
          <span className="min-w-0 truncate text-xs text-fg-subtle">
            {selectedCountLabel(selected.length)}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className={bulkActionClass}
              onClick={() => onSelectAll(filtered.map((s) => s.name))}
            >
              {selectAllLabel}
            </button>
            <button
              type="button"
              className={bulkActionClass}
              onClick={() => onSelectNone(filtered.map((s) => s.name))}
            >
              {selectNoneLabel}
            </button>
          </span>
        </div>
      )}
      <div className="max-h-56 overflow-y-auto">
        {skills.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-fg-subtle">{emptyHint}</p>
        ) : filtered.length === 0 ? (
          <p className="px-3 py-1.5 text-xs text-fg-subtle">{noMatchHint}</p>
        ) : (
          filtered.map((s) => {
            const on = selected.includes(s.name);
            return (
              <MenuItem
                key={s.name}
                density="sm"
                aria-pressed={on}
                checked={on}
                onSelect={() => onToggle(s.name)}
                glyph={
                  <SkillIcon
                    icon={s.icon}
                    fallback={s.fallbackIcon}
                    size={ICON_SIZE.inlineGlyph}
                    className="shrink-0 text-fg-subtle"
                  />
                }
                label={
                  <>
                    <span className="font-mono">{s.name}</span>{" "}
                    <span className="text-fg-subtle">{descriptionOf(s, locale)}</span>
                  </>
                }
              />
            );
          })
        )}
      </div>
    </>
  );
}
