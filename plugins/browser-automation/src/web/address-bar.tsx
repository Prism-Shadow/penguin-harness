/**
 * The agent browser's address bar: shows the page's address, takes a URL, a bare domain or a
 * search (address.ts decides which), and offers matching pages from the built-in browser's
 * history underneath while the user types. On the user's own Chrome it offers none: that history
 * is the built-in browser's, and Chrome keeps its own.
 *
 * It is the kit's `Combobox` with free text: the text stays what the user typed, the arrows move
 * the highlight through the suggestions and back to the typed text (`loopFocus`), Enter goes to
 * the highlighted page or the typed one, and Escape closes the list first, then reverts the text.
 * The list is the kit's popup, portaled above the page it hangs over.
 */
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from "react";
import type { BuiltinBrowserHistoryEntry } from "@prismshadow/penguin-server/api";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@prismshadow/penguin-kit";
import * as api from "./api";
import { S } from "./strings";
import { displayAddress, normalizeAddress } from "./address";

/** How many history rows the list shows. */
const SUGGESTION_LIMIT = 8;
/** Typing pause before the history is asked (ms): one request per word, not per keystroke. */
const SUGGEST_DELAY_MS = 120;

export function AddressBar({
  url,
  onNavigate,
  inputRef,
  disabled = false,
  suggest = true,
}: {
  /** The address of the page on screen ("" with none). */
  url: string;
  onNavigate: (url: string) => void;
  inputRef?: Ref<HTMLInputElement>;
  disabled?: boolean;
  /** Whether to offer the built-in browser's history while the user types. */
  suggest?: boolean;
}) {
  const fieldRef = useRef<HTMLInputElement | null>(null);
  /** What the user typed; null while not editing, when the field shows the page's address. */
  const [draft, setDraft] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<BuiltinBrowserHistoryEntry[]>([]);
  /** The suggestion the keyboard or pointer rests on; null for the typed text. */
  const highlighted = useRef<BuiltinBrowserHistoryEntry | null>(null);
  /** Answers only count for the latest question: typing on makes earlier ones stale. */
  const querySeq = useRef(0);
  /**
   * Set by a focus that arrived with a mouse press: the address is selected whole on focus, and
   * the release of that same press would otherwise drop a caret into it instead.
   */
  const keepSelection = useRef(false);
  const text = draft ?? displayAddress(url);
  const listOpen = draft !== null && suggestions.length > 0;

  // Ask the history for what is typed, after a short pause; the typed text itself, trimmed, is
  // the query — an address typed in full still matches the pages it names.
  useEffect(() => {
    const query = suggest ? (draft?.trim() ?? "") : "";
    const seq = ++querySeq.current;
    if (query === "") {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .searchBuiltinBrowserHistory(query, SUGGESTION_LIMIT)
        .then(({ entries }) => {
          if (seq !== querySeq.current) return;
          highlighted.current = null;
          setSuggestions(entries);
        })
        .catch(() => {
          if (seq === querySeq.current) setSuggestions([]);
        });
    }, SUGGEST_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft, suggest]);

  const stopEditing = () => {
    querySeq.current += 1;
    highlighted.current = null;
    setDraft(null);
    setSuggestions([]);
  };

  const go = (target: string | null) => {
    stopEditing();
    fieldRef.current?.blur();
    if (target !== null) onNavigate(target);
  };

  const onKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement> & { preventBaseUIHandler?: () => void },
  ) => {
    if (event.nativeEvent.isComposing) return; // an IME is still composing the text
    if (event.key === "Enter") {
      // A highlighted suggestion is the combobox's to pick; the typed text is ours to load.
      if (listOpen && highlighted.current !== null) return;
      event.preventDefault();
      event.preventBaseUIHandler?.();
      go(normalizeAddress(text));
      return;
    }
    if (event.key === "Escape" && !listOpen) {
      event.preventBaseUIHandler?.();
      stopEditing();
      requestAnimationFrame(() => fieldRef.current?.select());
    }
  };

  const setRefs = (element: HTMLInputElement | null) => {
    fieldRef.current = element;
    if (typeof inputRef === "function") inputRef(element);
    else if (inputRef) inputRef.current = element;
  };

  return (
    <Combobox<BuiltinBrowserHistoryEntry>
      items={suggestions}
      filter={null}
      value={null}
      inputValue={text}
      open={listOpen}
      autoHighlight={false}
      loopFocus
      openOnInputClick={false}
      disabled={disabled}
      inputRef={setRefs}
      itemToStringLabel={(entry) => entry.url}
      onInputValueChange={(next, details) => {
        // Only the user's typing edits the text; a pick navigates instead of filling the field.
        if (details.reason === "input-change") setDraft(next);
      }}
      onOpenChange={(open) => {
        if (!open) setSuggestions([]);
      }}
      onItemHighlighted={(entry) => {
        highlighted.current = entry ?? null;
      }}
      onValueChange={(entry) => {
        if (entry !== null) go(entry.url);
      }}
    >
      <ComboboxInput
        showTrigger={false}
        disabled={disabled}
        aria-label={S.builtinBrowser.address}
        data-testid="builtin-browser-address"
        placeholder={S.builtinBrowser.addressPlaceholder}
        spellCheck={false}
        // An address is nobody's login: browsers and password managers stay out of the field.
        autoComplete="off"
        data-1p-ignore=""
        data-lpignore="true"
        data-bwignore=""
        data-form-type="other"
        className="min-w-0 flex-1"
        onMouseDown={(event) => {
          keepSelection.current = document.activeElement !== event.currentTarget;
        }}
        onMouseUp={(event) => {
          if (keepSelection.current) event.preventDefault();
          keepSelection.current = false;
        }}
        onFocus={(event) => event.currentTarget.select()}
        onBlur={stopEditing}
        onKeyDown={onKeyDown}
      />
      <ComboboxContent aria-label={S.builtinBrowser.suggestions}>
        <ComboboxList>
          {(entry: BuiltinBrowserHistoryEntry) => (
            <ComboboxItem key={entry.url} value={entry}>
              <span className="flex min-w-0 flex-col">
                <span className="wrap-anywhere">
                  {entry.title.trim() !== "" ? entry.title : entry.url}
                </span>
                <span title={entry.url} className="truncate text-xs text-muted-foreground">
                  {entry.url}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}
