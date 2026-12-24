import { useEffect, useRef } from "react";
import {
  AppTitleRow,
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  PageFrame,
  SearchInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Status,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { useEstimate, when, type View } from "./shared.js";
import type { Strings } from "./strings.js";
import type { Status as TicketStatus, Ticket } from "./tickets.js";

export interface Search {
  query: string;
  status: TicketStatus | "all";
}

const STATUSES: readonly TicketStatus[] = ["running", "answered", "failed", "open", "resolved"];
/** From how many questions on they are searched rather than looked through. */
const SEARCH_FROM = 5;
/** The first words of an answer, without its marks. */
const gist = (text = "") =>
  text
    .replace(/\s*\[\d+\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*]|\d+[.)]|>|`{3}\w*)\s+/gm, "")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);

/** What a row says under its title: only what sets this question apart from the others. */
function Differs({ ticket, copy }: { ticket: Ticket; copy: Strings }) {
  const running = ticket.status === "running";
  const estimate = useEstimate(running ? ticket.updatedAt : undefined, copy);
  const answer = gist(ticket.messages.filter(({ role }) => role === "assistant").at(-1)?.text);
  const [status, word, more]: [RunStatus | null, string, string | null] = running
    ? ["running", copy.running, estimate]
    : ticket.status === "failed"
      ? ticket.stopped
        ? ["stopped", copy.stoppedStatus, null]
        : ["error", copy.failed, ticket.error]
      : ticket.status === "open"
        ? ["idle", copy.open, answer]
        : ticket.unread
          ? ["success", copy.unread, answer]
          : [null, "", answer];
  return (
    <ItemDescription className="flex min-w-0 items-center gap-2">
      {status && (
        <Status status={status} className="shrink-0">
          {word}
        </Status>
      )}
      <span className="min-w-0 truncate">{more}</span>
    </ItemDescription>
  );
}

export function List({
  copy,
  language,
  store,
  go,
  tickets,
  left,
  search: { query, status },
  setSearch,
}: View & {
  tickets: Ticket[];
  /** The question the person comes back from. */
  left: string | null;
  search: Search;
  setSearch: (search: Search) => void;
}) {
  const wanted = query.trim().toLowerCase();
  const shown = tickets.filter(
    (ticket) =>
      (status === "all" || ticket.status === status) &&
      [ticket.title, ...ticket.messages.map(({ text }) => text)]
        .join(" ")
        .toLowerCase()
        .includes(wanted),
  );
  const filtered = wanted !== "" || status !== "all";
  const groups: [string | null, Ticket[]][] = [
    [null, shown.filter((ticket) => ticket.status !== "resolved")],
    [copy.resolved, shown.filter((ticket) => ticket.status === "resolved")],
  ];
  const offered = [
    { value: "all", label: copy.all },
    ...STATUSES.filter(
      (one) => one === status || tickets.some((ticket) => ticket.status === one),
    ).map((one) => ({ value: one, label: copy[one] })),
  ];
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus(), []);

  return (
    <div className="flex h-full flex-col">
      <AppTitleRow
        title={copy.title}
        buttons={[{ id: "new", label: copy.newTicket, primary: true, onPress: () => go("/new") }]}
      />
      <PageFrame contentClassName="max-w-3xl">
        {store.unread && (
          <Alert variant="destructive">
            <AlertTitle>{store.unread}</AlertTitle>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void store.refresh()}>
                {copy.tryAgain}
              </Button>
            </AlertAction>
          </Alert>
        )}
        {(tickets.length >= SEARCH_FROM || filtered) && (
          <div className="flex items-center gap-2">
            <SearchInput
              className="min-w-0 flex-1"
              value={query}
              onValueChange={(next) => setSearch({ query: next, status })}
              placeholder={copy.search}
              aria-label={copy.search}
            />
            <span role="status" className="shrink-0 text-xs text-muted-foreground empty:hidden">
              {filtered && copy.count(shown.length, tickets.length)}
            </span>
            <Select
              items={offered}
              value={status}
              onValueChange={(next) =>
                setSearch({ query, status: (next ?? "all") as Search["status"] })
              }
            >
              <SelectTrigger aria-label={copy.status}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end" alignItemWithTrigger={false}>
                {offered.map(({ value, label }) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {shown.length === 0 && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{copy.noMatches(query.trim())}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => setSearch({ query: "", status: "all" })}>
                {copy.clear}
              </Button>
            </EmptyContent>
          </Empty>
        )}
        {groups.map(
          ([name, items]) =>
            items.length > 0 && (
              <InsetGroup key={name}>
                {name && <InsetGroupLabel>{name}</InsetGroupLabel>}
                <InsetGroupContent role="list" aria-label={name ?? copy.allTickets}>
                  {items.map((ticket) => (
                    <div key={ticket.id} role="listitem">
                      <Item
                        className="flex-nowrap rounded-none text-start hover:bg-muted"
                        render={
                          <button
                            type="button"
                            ref={ticket.id === left ? back : null}
                            onClick={() => go(`/q/${ticket.id}`)}
                          />
                        }
                      >
                        <ItemContent className="min-w-0">
                          <ItemTitle className="wrap-anywhere">
                            {ticket.title || ticket.messages[0]?.text}
                          </ItemTitle>
                          <Differs ticket={ticket} copy={copy} />
                        </ItemContent>
                        <ItemActions>
                          <time
                            dateTime={ticket.updatedAt}
                            className="text-xs text-muted-foreground"
                          >
                            {when(ticket.updatedAt, language)}
                          </time>
                        </ItemActions>
                      </Item>
                    </div>
                  ))}
                </InsetGroupContent>
              </InsetGroup>
            ),
        )}
      </PageFrame>
    </div>
  );
}
