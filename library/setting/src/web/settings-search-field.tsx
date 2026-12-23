/**
 * The Settings search as the sidebar and the phone's list of categories draw it: a field, and
 * under it, while it holds something, what it names in place of the categories.
 */
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  type SearchInput,
} from "@prismshadow/penguin-kit";
import { S, isSettingsPath } from "@prismshadow/penguin-web/internal";
import { PageIconMark } from "./settings-kit";
import type { SearchResult } from "./settings-search";
import { useSettingsSearch } from "./settings-search-index";

/**
 * What the search field names: the matching rows, best first, each with the category it is in;
 * choosing one opens its page at the row. Arrow down from the field moves into the list.
 */
function SearchResults({
  query,
  results,
  onNavigate,
  listRef,
}: {
  query: string;
  results: readonly SearchResult[];
  onNavigate: (() => void) | undefined;
  listRef: RefObject<HTMLUListElement | null>;
}) {
  if (results.length === 0) {
    return (
      <p role="status" className="px-2 py-3 text-sm text-muted-foreground break-keep">
        {S.settingsPage.noResults(query.trim())}
      </p>
    );
  }
  return (
    <nav aria-label={S.settingsPage.searchResults}>
      <SidebarMenu
        ref={listRef}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          const links = [...(listRef.current?.querySelectorAll<HTMLElement>("a") ?? [])];
          const at = links.indexOf(document.activeElement as HTMLElement);
          const next = links[at + (event.key === "ArrowDown" ? 1 : -1)];
          if (next !== undefined) {
            event.preventDefault();
            next.focus();
          }
        }}
      >
        {results.map((result) => (
          <SidebarMenuItem key={result.row.id}>
            <SidebarMenuButton size="lg" render={<Link to={result.to} onClick={onNavigate} />}>
              <PageIconMark
                name={
                  result.row.outside === undefined
                    ? (result.row.icon ?? result.row.category)
                    : "appWindow"
                }
                line
              />
              <span className="grid min-w-0 flex-1 leading-tight">
                <span className="truncate">{result.label}</span>
                {result.where !== undefined && (
                  <span className="truncate text-xs text-muted-foreground">{result.where}</span>
                )}
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </nav>
  );
}

/**
 * What was last searched for, and the history entry it was typed at: a result may open a screen
 * outside Settings, and Back then finds the query and its results again.
 */
let searched = { at: "", query: "" };

/**
 * The field's props, and the results in place of the categories (null while it is empty). Enter
 * opens the best one; arrow down moves into the list. `onNavigate` runs as one is opened.
 */
export function useSettingsSearchField(onNavigate?: () => void): {
  field: Partial<ComponentProps<typeof SearchInput>>;
  results: ReactNode | null;
} {
  const navigate = useNavigate();
  const { key, pathname } = useLocation();
  const [query, setQuery] = useState(() => (searched.at === key ? searched.query : ""));
  const listRef = useRef<HTMLUListElement | null>(null);
  const searching = query.trim() !== "";
  const search = useSettingsSearch(searching);
  useEffect(() => {
    // On the way out it is still drawn, at an address of another screen.
    if (isSettingsPath(pathname)) searched = { at: key, query };
  }, [key, pathname, query]);
  const found = useMemo(() => (searching ? search(query) : []), [searching, search, query]);
  return {
    field: {
      value: query,
      onValueChange: setQuery,
      placeholder: S.settingsPage.searchPlaceholder,
      "aria-label": S.settingsPage.searchLabel,
      onKeyDown: (event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          listRef.current?.querySelector<HTMLElement>("a")?.focus();
        } else if (event.key === "Enter" && found[0] !== undefined) {
          event.preventDefault();
          void navigate(found[0].to);
          onNavigate?.();
        }
      },
    },
    results: searching ? (
      <SearchResults query={query} results={found} listRef={listRef} onNavigate={onNavigate} />
    ) : null,
  };
}
