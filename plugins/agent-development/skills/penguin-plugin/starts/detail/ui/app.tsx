// Things on the left, the chosen one in full on the right: tickets, patients, recipes, notes.
import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeftIcon, InboxIcon } from "lucide-react";
import {
  Button,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldError,
  FieldLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
  Status,
  Textarea,
  Timeline,
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineTime,
  toast,
} from "@prismshadow/penguin-kit";

type Entry = { id: string; at: string; text: string };
type Ticket = {
  id: string;
  title: string;
  from: string;
  opened: string;
  done: boolean;
  entries: Entry[];
};

const when = (at: string) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Asks the handler; what it refuses comes back as an error with its own words. */
async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await fetch(`../api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const said = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(said.error ?? `The server answered ${answer.status}.`);
  return said as T;
}

function App() {
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  const load = () =>
    ask<{ tickets: Ticket[] }>("GET", "/tickets").then(
      (said) => (setTickets(said.tickets), setFailed(false)),
      () => setFailed(true),
    );
  useEffect(() => void load(), []);

  if (failed)
    return (
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyTitle>The tickets couldn't be loaded</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void load()}>Try again</Button>
        </EmptyContent>
      </Empty>
    );
  if (tickets === null) return <Spinner className="m-6" />;
  if (tickets.length === 0)
    return (
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <InboxIcon />
          </EmptyMedia>
          <EmptyTitle>No tickets</EmptyTitle>
          <EmptyDescription>New questions show here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  const open = tickets.find((ticket) => ticket.id === chosen);
  // Wide: both beside each other. Narrow: the list, or the one thing with a way back.
  return (
    <div className="grid h-dvh md:grid-cols-[18rem_1fr]">
      <nav
        aria-label="Tickets"
        className={`overflow-y-auto p-3 md:block md:border-r ${open ? "hidden" : ""}`}
      >
        <ItemGroup>
          {tickets.map((ticket) => (
            <Item
              key={ticket.id}
              size="sm"
              variant={ticket.id === chosen ? "muted" : "default"}
              render={
                <button
                  type="button"
                  aria-current={ticket.id === chosen}
                  onClick={() => setChosen(ticket.id)}
                />
              }
            >
              <ItemContent>
                <ItemTitle>{ticket.title}</ItemTitle>
                <ItemDescription>{ticket.from}</ItemDescription>
              </ItemContent>
              <ItemActions>
                {ticket.done ? <Status status="success">Done</Status> : null}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      </nav>
      {open ? (
        <Detail key={open.id} ticket={open} load={load} back={() => setChosen(null)} />
      ) : (
        <Empty className="hidden md:flex">
          <EmptyHeader>
            <EmptyTitle>Choose a ticket</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
    </div>
  );
}

function Detail(props: { ticket: Ticket; load: () => Promise<void>; back: () => void }) {
  const { ticket } = props;
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return setError("Write a note first.");
    setBusy(true);
    try {
      await ask("POST", `/tickets/${ticket.id}/entries`, { text });
      await props.load();
      setText("");
      setError("");
    } catch (refusal) {
      setError(refusal instanceof Error ? refusal.message : String(refusal));
    }
    setBusy(false);
  }
  const toggle = () =>
    ask("PUT", `/tickets/${ticket.id}/done`, { done: !ticket.done })
      .then(props.load)
      .catch((refusal) => toast.add({ title: "Not saved", description: String(refusal) }));

  return (
    <PageFrame>
      <Button
        variant="ghost"
        size="sm"
        className="-ms-2.5 self-start md:hidden"
        onClick={props.back}
      >
        <ArrowLeftIcon />
        All tickets
      </Button>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{ticket.title}</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant={ticket.done ? "outline" : "default"} onClick={() => void toggle()}>
            {ticket.done ? "Open again" : "Mark as done"}
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <Section>
        <SectionHeader>
          <SectionTitle>Details</SectionTitle>
        </SectionHeader>
        <SectionContent>
          <DescriptionList>
            <DescriptionListItem>
              <DescriptionListTerm>From</DescriptionListTerm>
              <DescriptionListDetails>{ticket.from || "Unknown"}</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>Opened</DescriptionListTerm>
              <DescriptionListDetails>{when(ticket.opened)}</DescriptionListDetails>
            </DescriptionListItem>
          </DescriptionList>
        </SectionContent>
      </Section>

      <Section>
        <SectionHeader>
          <SectionTitle>Notes</SectionTitle>
        </SectionHeader>
        <SectionContent className="flex flex-col gap-4">
          {ticket.entries.length > 0 ? (
            <Timeline>
              {ticket.entries.map((entry) => (
                <TimelineItem key={entry.id}>
                  <TimelineIndicator />
                  <TimelineContent>
                    <TimelineHeader>
                      <TimelineTime dateTime={entry.at}>{when(entry.at)}</TimelineTime>
                    </TimelineHeader>
                    <TimelineDescription className="text-foreground">
                      {entry.text}
                    </TimelineDescription>
                  </TimelineContent>
                </TimelineItem>
              ))}
            </Timeline>
          ) : null}
          <form noValidate className="flex flex-col gap-3" onSubmit={(event) => void add(event)}>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="note">New note</FieldLabel>
              <Textarea
                id="note"
                value={text}
                onChange={(event) => setText(event.target.value)}
                aria-invalid={error !== ""}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            <Button type="submit" variant="outline" className="self-end" disabled={busy}>
              Add note
            </Button>
          </form>
        </SectionContent>
      </Section>
    </PageFrame>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
