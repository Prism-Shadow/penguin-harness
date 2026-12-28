// Things on the left, the chosen one in full on the right: tickets, patients, contracts, notes.
import { useEffect, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowLeftIcon, InboxIcon } from "lucide-react";
import {
  AppTitleRow,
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
  ItemContent,
  ItemDescription,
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
  Skeleton,
  Textarea,
  toast,
  useKitLocale,
  type KitLocale,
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

const en = {
  tickets: "Tickets",
  all: "All tickets",
  waiting: (count: number) => (count === 1 ? "1 is waiting" : `${count} are waiting`),
  notesOf: (count: number) => (count === 1 ? "1 note" : `${count} notes`),
  done: "Done",
  markDone: "Mark as done",
  openAgain: "Open again",
  details: "Details",
  from: "From",
  unknown: "Unknown",
  opened: "Opened",
  notes: "Notes",
  newNote: "New note",
  addNote: "Add note",
  saving: "Saving…",
  writeFirst: "Write a note first.",
  notSaved: "Not saved. Try again.",
  empty: "No tickets",
  emptyHint: "New questions show here.",
  loadFailed: "The tickets couldn't be loaded",
  again: "Try again",
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    tickets: "工单",
    all: "全部工单",
    waiting: (count) => `${count} 个待处理`,
    notesOf: (count) => `${count} 条备注`,
    done: "已完成",
    markDone: "标为已完成",
    openAgain: "重新打开",
    details: "详情",
    from: "来自",
    unknown: "未知",
    opened: "创建时间",
    notes: "备注",
    newNote: "新备注",
    addNote: "添加备注",
    saving: "正在保存…",
    writeFirst: "请先填写备注。",
    notSaved: "没有保存，请重试。",
    empty: "没有工单",
    emptyHint: "新的问题会显示在这里。",
    loadFailed: "工单加载失败",
    again: "重试",
  },
};

/** The page's words and times, in the language chosen in the app. */
function useText() {
  const locale = useKitLocale();
  return {
    t: TEXT[locale],
    when: (at: string) =>
      new Date(at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
  };
}

/** Asks the handler; an answer that is no success comes back as an error. */
async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await fetch(`../api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const said = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(said.error ?? String(answer.status));
  return said as T;
}

function App() {
  const { t } = useText();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  // What is typed for each ticket, kept while another one is open.
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = () =>
    ask<{ tickets: Ticket[] }>("GET", "/tickets").then(
      (said) => (setTickets(said.tickets), setFailed(false)),
      () => setFailed(true),
    );
  useEffect(() => void load(), []);

  if (failed)
    return (
      <Page title={t.tickets}>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.loadFailed}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void load()}>{t.again}</Button>
          </EmptyContent>
        </Empty>
      </Page>
    );
  if (tickets === null) return <Waiting />;
  if (tickets.length === 0)
    return (
      <Page title={t.tickets}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <InboxIcon />
            </EmptyMedia>
            <EmptyTitle>{t.empty}</EmptyTitle>
            <EmptyDescription>{t.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Page>
    );

  const open = tickets.find((ticket) => ticket.id === chosen);
  // Wide: both beside each other, with the first that waits open. Narrow: the list, or the one
  // thing with a way back.
  const shown = open ?? tickets.find((ticket) => !ticket.done) ?? tickets[0]!;
  return (
    <Page title={t.tickets}>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] md:grid-cols-[20rem_1fr]">
        <nav
          aria-label={t.tickets}
          className={`overflow-y-auto p-3 md:block md:border-r ${open ? "hidden" : ""}`}
        >
          <p className="px-2.5 pb-2 text-sm text-muted-foreground">
            {t.waiting(tickets.filter((ticket) => !ticket.done).length)}
          </p>
          <ul className="flex flex-col gap-1">
            {tickets.map((ticket) => (
              <Item key={ticket.id} render={<li />} size="sm" selected={ticket === shown}>
                <ItemContent>
                  <ItemTitle
                    lines={2}
                    className="text-base"
                    render={
                      <button
                        type="button"
                        aria-current={ticket === shown || undefined}
                        onClick={() => setChosen(ticket.id)}
                      />
                    }
                  >
                    {ticket.title}
                  </ItemTitle>
                  <ItemDescription>
                    {[
                      ticket.done && t.done,
                      ticket.from || t.unknown,
                      t.notesOf(ticket.entries.length),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </ItemDescription>
                </ItemContent>
              </Item>
            ))}
          </ul>
        </nav>
        <div className={open ? "contents" : "hidden md:contents"}>
          <Detail
            key={shown.id}
            ticket={shown}
            note={notes[shown.id] ?? ""}
            setNote={(text) => setNotes((now) => ({ ...now, [shown.id]: text }))}
            load={load}
            back={() => setChosen(null)}
          />
        </div>
      </div>
    </Page>
  );
}

function Detail(props: {
  ticket: Ticket;
  note: string;
  setNote: (text: string) => void;
  load: () => Promise<void>;
  back: () => void;
}) {
  const { ticket, note } = props;
  const { t, when } = useText();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) return setError(t.writeFirst);
    setBusy(true);
    try {
      await ask("POST", `/tickets/${ticket.id}/entries`, { text: note });
      await props.load();
      props.setNote("");
      setError("");
    } catch {
      setError(t.notSaved);
    }
    setBusy(false);
  }
  const toggle = () =>
    ask("PUT", `/tickets/${ticket.id}/done`, { done: !ticket.done })
      .then(props.load)
      .catch(() => toast.add({ title: t.notSaved }));

  return (
    <PageFrame>
      <Button
        variant="ghost"
        size="sm"
        className="-ms-2.5 self-start md:hidden"
        onClick={props.back}
      >
        <ArrowLeftIcon />
        {t.all}
      </Button>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{ticket.title}</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant={ticket.done ? "outline" : "default"} onClick={() => void toggle()}>
            {ticket.done ? t.openAgain : t.markDone}
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <Section>
        <SectionHeader>
          <SectionTitle>{t.details}</SectionTitle>
        </SectionHeader>
        <SectionContent>
          <DescriptionList>
            <DescriptionListItem>
              <DescriptionListTerm>{t.from}</DescriptionListTerm>
              <DescriptionListDetails>{ticket.from || t.unknown}</DescriptionListDetails>
            </DescriptionListItem>
            <DescriptionListItem>
              <DescriptionListTerm>{t.opened}</DescriptionListTerm>
              <DescriptionListDetails>{when(ticket.opened)}</DescriptionListDetails>
            </DescriptionListItem>
          </DescriptionList>
        </SectionContent>
      </Section>

      <Section>
        <SectionHeader>
          <SectionTitle>{t.notes}</SectionTitle>
        </SectionHeader>
        <SectionContent className="flex flex-col gap-4">
          {ticket.entries.length > 0 ? (
            <ul className="flex flex-col gap-4">
              {ticket.entries.map((entry) => (
                <li key={entry.id}>
                  <time dateTime={entry.at} className="text-xs text-muted-foreground">
                    {when(entry.at)}
                  </time>
                  <p className="text-base whitespace-pre-wrap wrap-anywhere">{entry.text}</p>
                </li>
              ))}
            </ul>
          ) : null}
          <form noValidate className="flex flex-col gap-3" onSubmit={(event) => void add(event)}>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="note">{t.newNote}</FieldLabel>
              <Textarea
                id="note"
                value={note}
                readOnly={busy}
                onChange={(event) => props.setNote(event.target.value)}
                aria-invalid={error !== ""}
              />
              {error ? <FieldError>{error}</FieldError> : null}
            </Field>
            <Button type="submit" variant="outline" className="self-end" disabled={busy}>
              {busy ? t.saving : t.addNote}
            </Button>
          </form>
        </SectionContent>
      </Section>
    </PageFrame>
  );
}

/**
 * The page under its title. In the app's window the title and the buttons stand on the window's own
 * top row; in a dock, on a phone and in a tab this row is drawn here.
 */
function Page({ children, ...row }: ComponentProps<typeof AppTitleRow> & { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow {...row} />
      {children}
    </div>
  );
}

/** The page's shape while it loads. It fades in after a second, so a fast load shows nothing. */
function Waiting() {
  const { t } = useText();
  return (
    <Page title={t.tickets}>
      <PageFrame>
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          {[1, 2, 3, 4].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      </PageFrame>
    </Page>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
