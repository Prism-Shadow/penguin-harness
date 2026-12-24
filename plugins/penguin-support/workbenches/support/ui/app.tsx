import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AppTitleRow,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemContent,
  PageFrame,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { Ask } from "./ask.js";
import { List, type Search } from "./list.js";
import { Question } from "./question.js";
import type { Draft, Language, Place } from "./shared.js";
import dictionaries, { type Strings } from "./strings.js";
import { useTickets, type Tickets } from "./tickets.js";

/** The app's language: the frame writes it on the root. A tab of its own takes the last one used. */
function useLanguage(): Language {
  const root = document.documentElement;
  const read = (): Language => (root.lang.startsWith("zh") ? "zh" : "en");
  const [language, setLanguage] = useState(() => {
    if (!root.lang)
      try {
        root.lang = localStorage.getItem("penguin.lang") ?? navigator.language;
      } catch {
        root.lang = navigator.language;
      }
    return read();
  });
  useEffect(() => {
    const change = () => setLanguage(read());
    const seen = new MutationObserver(change);
    seen.observe(root, { attributeFilter: ["lang"] });
    change();
    return () => seen.disconnect();
  }, []);
  return language;
}

/** The page's place, said to the app so that its address leads back here. */
function usePlace(): [Place, (place: Place) => void] {
  const known = (at: string): Place => (/^\/(new|q\/[\w-]+)$/.test(at) ? (at as Place) : "/");
  const [place, setPlace] = useState(() => known(location.hash.slice(1)));
  useEffect(() => {
    const moved = ({ source, origin, data }: MessageEvent) => {
      if (source !== parent || origin !== location.origin) return;
      if (data?.type === "penguin:location") setPlace(known(String(data.at)));
    };
    addEventListener("message", moved);
    return () => removeEventListener("message", moved);
  }, []);
  const go = (next: Place) => {
    setPlace(next);
    history.replaceState(null, "", "#" + next);
    parent.postMessage({ type: "penguin:location", at: next }, location.origin);
  };
  return [place, go];
}

/** The page until the questions have been read once, or why they could not be. */
function Loading({ copy, store }: { copy: Strings; store: Tickets }) {
  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow title={copy.title} />
      <PageFrame contentClassName="max-w-3xl">
        {store.unread ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{copy.loadFailed}</EmptyTitle>
              <EmptyDescription>{store.unread}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void store.refresh()}>
                {copy.tryAgain}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <InsetGroup role="status" aria-label={copy.loading}>
            <InsetGroupContent>
              {["w-1/2", "w-2/5", "w-3/5"].map((width) => (
                <Item key={width}>
                  <ItemContent>
                    <Skeleton className={`h-4 ${width}`} />
                    <Skeleton className="h-4 w-4/5" />
                  </ItemContent>
                </Item>
              ))}
            </InsetGroupContent>
          </InsetGroup>
        )}
      </PageFrame>
    </div>
  );
}

function App() {
  const language = useLanguage();
  const copy: Strings = dictionaries[language];
  const store = useTickets(copy);
  const [place, go] = usePlace();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState<Search>({ query: "", status: "all" });
  const [left, setLeft] = useState<string | null>(null);
  const { tickets } = store;
  const open = place.startsWith("/q/") ? place.slice(3) : null;
  const ticket = tickets?.find(({ id }) => id === open);
  useEffect(() => void (document.title = copy.title), [copy]);
  useEffect(() => {
    if (open !== null) setLeft(open);
  }, [open]);

  useEffect(() => {
    // Escape goes back to the list, but takes no words with it that were just typed.
    const back = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target instanceof HTMLTextAreaElement && event.target.value !== "") return;
      if (place !== "/") go("/");
    };
    addEventListener("keydown", back);
    return () => removeEventListener("keydown", back);
  });

  const view = { copy, language, store, go };
  const draftOf = (key: string): Draft => ({
    draft: drafts[key] ?? "",
    setDraft: (text) => setDrafts((now) => ({ ...now, [key]: text })),
  });
  if (tickets === null) return <Loading copy={copy} store={store} />;
  if (ticket) return <Question key={ticket.id} {...view} {...draftOf(ticket.id)} ticket={ticket} />;
  if (tickets.length === 0 || place === "/new")
    return <Ask {...view} {...draftOf("new")} first={tickets.length === 0} />;
  return <List {...view} tickets={tickets} left={left} search={search} setSearch={setSearch} />;
}

export const root = createRoot(document.getElementById("root")!);
root.render(<App />);
