// A sheet to fill in, print or save as PDF: quote, invoice, certificate, packing list.
// Everything with print:hidden stays off the paper.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { PlusIcon, Trash2Icon } from "lucide-react";
import {
  AppTitleRow,
  Button,
  Card,
  CardContent,
  DatePicker,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  NumberInput,
  PageFrame,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
  useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Line = { id: string; what: string; count: number; price: number };
type Quote = {
  number: string;
  from: string;
  to: string;
  date: string;
  note: string;
  lines: Line[];
};

const line = (): Line => ({ id: crypto.randomUUID(), what: "", count: 1, price: 0 });
const blank = (): Quote => ({
  number: "Q-001",
  from: "",
  to: "",
  date: new Date().toLocaleDateString("sv"),
  note: "",
  lines: [line()],
});
const en = {
  quote: "Quote",
  print: "Print or save as PDF",
  saving: "Saving…",
  saved: "Saved",
  notSaved: "Not saved. Your entries are still here.",
  loadFailed: "The quote couldn't be loaded",
  again: "Try again",
  from: "From",
  to: "To",
  number: "Number",
  date: "Date",
  lines: "Lines",
  addLine: "Add line",
  what: "What",
  whatIn: (line: number) => `What, line ${line}`,
  removeLine: (line: number) => `Remove line ${line}`,
  removed: (line: number) => `Line ${line} removed`,
  undo: "Undo",
  count: "Count",
  priceField: "Price in dollars",
  price: "Price",
  sum: "Sum",
  total: "Total",
  note: "Note",
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    quote: "报价单",
    print: "打印或存为 PDF",
    saving: "正在保存…",
    saved: "已保存",
    notSaved: "没有保存，填写的内容还在。",
    loadFailed: "报价单加载失败",
    again: "重试",
    from: "报价方",
    to: "客户",
    number: "编号",
    date: "日期",
    lines: "明细",
    addLine: "添加一行",
    what: "项目",
    whatIn: (line) => `第 ${line} 行的项目`,
    removeLine: (line) => `删除第 ${line} 行`,
    removed: (line) => `已删除第 ${line} 行`,
    undo: "撤销",
    count: "数量",
    priceField: "单价（美元）",
    price: "单价",
    sum: "金额",
    total: "合计",
    note: "备注",
  },
};

/** The page's words, sums and days, in the language chosen in the app. */
function useText() {
  const locale = useKitLocale();
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
  });
  return {
    t: TEXT[locale],
    money: (amount: number) => money.format(amount),
    count: (count: number) => count.toLocaleString(locale),
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { dateStyle: "long" }),
  };
}

function App() {
  const { t } = useText();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [failed, setFailed] = useState(false);
  // It saves itself. `kept` is the quote as the server has it, `refused` the one it didn't take.
  const [kept, setKept] = useState<Quote | null>(null);
  const [refused, setRefused] = useState<Quote | null>(null);
  const [stored, setStored] = useState(false);

  const load = () =>
    fetch("../api/quote")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
      .then(
        (said: { quote: Quote | null }) => {
          const now = said.quote ?? blank();
          setStored(said.quote !== null);
          setKept(now);
          setQuote(now);
          setFailed(false);
        },
        () => setFailed(true),
      );
  useEffect(() => void load(), []);

  const send = (sent: Quote, more?: RequestInit) =>
    fetch("../api/quote", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(sent),
      ...more,
    });
  /** The message that a save was refused. One stands until a save goes through again. */
  const warning = useRef<string | null>(null);

  async function save(sent: Quote) {
    const answer = await send(sent).catch(() => null);
    if (!answer?.ok) {
      setRefused(sent);
      warning.current ??= toast.add({
        type: "error",
        title: t.notSaved,
        actionProps: { children: t.again, onClick: () => setRefused(null) },
      });
      return;
    }
    if (warning.current) toast.close(warning.current);
    warning.current = null;
    setKept(sent);
    setStored(true);
  }
  // Half a second after the last change; whatever is typed meanwhile is another quote.
  useEffect(() => {
    if (quote === null || quote === kept || quote === refused) return;
    const soon = setTimeout(() => void save(quote), 500);
    return () => clearTimeout(soon);
  }, [quote, kept, refused]);
  // The page closes before that half second is over: what is typed goes out all the same.
  useEffect(() => {
    const leave = () => {
      if (quote !== null && quote !== kept) void send(quote, { keepalive: true });
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [quote, kept]);

  if (failed)
    return (
      <Page title={t.quote}>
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
  if (quote === null) return <Waiting />;

  const set = (part: Partial<Quote>) => setQuote((now) => now && { ...now, ...part });
  const setLine = (id: string, part: Partial<Line>) =>
    set({ lines: quote.lines.map((one) => (one.id === id ? { ...one, ...part } : one)) });
  function removeLine(one: Line, i: number) {
    set({ lines: quote!.lines.filter((other) => other !== one) });
    const id = toast.add({
      title: t.removed(i + 1),
      actionProps: {
        children: t.undo,
        onClick() {
          setQuote(
            (now) =>
              now && { ...now, lines: [...now.lines.slice(0, i), one, ...now.lines.slice(i)] },
          );
          toast.close(id);
        },
      },
    });
  }

  return (
    <Page
      title={t.quote}
      status={quote === refused ? t.notSaved : quote !== kept ? t.saving : stored ? t.saved : ""}
      buttons={[
        ...(quote === refused
          ? [{ id: "again", label: t.again, onPress: () => setRefused(null) }]
          : []),
        { id: "print", label: t.print, primary: true, onPress: () => window.print() },
      ]}
    >
      <PageFrame>
        <div className="grid gap-6 lg:grid-cols-2 print:block">
          <div className="flex flex-col gap-6 print:hidden">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="from">{t.from}</FieldLabel>
                <Input
                  id="from"
                  value={quote.from}
                  onChange={(event) => set({ from: event.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="to">{t.to}</FieldLabel>
                <Input
                  id="to"
                  value={quote.to}
                  onChange={(event) => set({ to: event.target.value })}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="number">{t.number}</FieldLabel>
                  <Input
                    id="number"
                    value={quote.number}
                    onChange={(event) => set({ number: event.target.value })}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="date">{t.date}</FieldLabel>
                  <DatePicker
                    id="date"
                    required
                    value={quote.date}
                    onValueChange={(date) => set({ date })}
                  />
                </Field>
              </div>
            </FieldGroup>

            <Section>
              <SectionHeader>
                <SectionTitle>{t.lines}</SectionTitle>
                <SectionAction>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => set({ lines: [...quote.lines, line()] })}
                  >
                    <PlusIcon />
                    {t.addLine}
                  </Button>
                </SectionAction>
              </SectionHeader>
              <SectionContent className="flex flex-col gap-6">
                {quote.lines.map((one, i) => (
                  <div key={one.id} className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      <Input
                        aria-label={t.whatIn(i + 1)}
                        placeholder={t.what}
                        value={one.what}
                        onChange={(event) => setLine(one.id, { what: event.target.value })}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t.removeLine(i + 1)}
                        onClick={() => removeLine(one, i)}
                      >
                        <Trash2Icon />
                      </Button>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(10rem,100%),1fr))] gap-2">
                      <Field>
                        <FieldLabel htmlFor={`count-${one.id}`}>{t.count}</FieldLabel>
                        <NumberInput
                          id={`count-${one.id}`}
                          min={0}
                          format={{ maximumFractionDigits: 3 }}
                          value={one.count}
                          onValueChange={(count) => setLine(one.id, { count: count ?? 0 })}
                        />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`price-${one.id}`}>{t.priceField}</FieldLabel>
                        <NumberInput
                          id={`price-${one.id}`}
                          min={0}
                          format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                          value={one.price}
                          onValueChange={(price) => setLine(one.id, { price: price ?? 0 })}
                        />
                      </Field>
                    </div>
                  </div>
                ))}
              </SectionContent>
            </Section>

            <Field>
              <FieldLabel htmlFor="note" optional>
                {t.note}
              </FieldLabel>
              <Textarea
                id="note"
                value={quote.note}
                onChange={(event) => set({ note: event.target.value })}
              />
            </Field>
          </div>

          <Paper quote={quote} />
        </div>
      </PageFrame>
    </Page>
  );
}

/**
 * The page under its title. In the app's window the title and the buttons stand on the window's own
 * top row; in a dock, on a phone and in a tab this row is drawn here.
 */
function Page({ children, ...row }: ComponentProps<typeof AppTitleRow> & { children: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col print:block print:h-auto">
      <AppTitleRow className="print:hidden" {...row} />
      {children}
    </div>
  );
}

/** The page's shape while it loads. It fades in after a second, so a fast load shows nothing. */
function Waiting() {
  const { t } = useText();
  return (
    <Page title={t.quote}>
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

// In whole cents, as they are shown, so that the figures on the paper add up.
const cents = (amount: number) => Math.round(Number(amount.toPrecision(15)));
const price = (one: Line) => cents(one.price * 100);
const sum = (one: Line) => cents(one.count * price(one));

/** What comes out of the printer, and what the reader sees beside the form while typing. */
function Paper({ quote }: { quote: Quote }) {
  const { t, money, count, day } = useText();
  const total = quote.lines.reduce((all, one) => all + sum(one), 0);
  return (
    <Card className="self-start print:ring-0">
      <CardContent className="flex flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
          <h2 className="text-xl font-semibold wrap-anywhere">
            {t.quote} <span className="inline-block">{quote.number}</span>
          </h2>
          <span className="whitespace-nowrap">{day(quote.date)}</span>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Party role={t.from} name={quote.from} />
          <Party role={t.to} name={quote.to} />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.what}</TableHead>
              <TableHead className="text-right max-sm:hidden">{t.count}</TableHead>
              <TableHead className="text-right max-sm:hidden">{t.price}</TableHead>
              <TableHead className="text-right">{t.sum}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quote.lines.map((one) => (
              <TableRow key={one.id}>
                <TableCell wrap>
                  {one.what || "–"}
                  {/* On a phone the count and the price stand under the name. */}
                  <div className="text-muted-foreground tabular-nums sm:hidden">
                    {count(one.count)} ×{" "}
                    <span className="whitespace-nowrap">{money(price(one) / 100)}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">
                  {count(one.count)}
                </TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">
                  {money(price(one) / 100)}
                </TableCell>
                <TableCell className="text-right tabular-nums">{money(sum(one) / 100)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={4}>
                <div className="flex items-center justify-between gap-4">
                  {t.total}
                  <span className="text-2xl font-semibold tabular-nums">{money(total / 100)}</span>
                </div>
              </TableCell>
            </TableRow>
          </TableFooter>
        </Table>
        {quote.note ? <p className="whitespace-pre-wrap wrap-anywhere">{quote.note}</p> : null}
      </CardContent>
    </Card>
  );
}

function Party({ role, name }: { role: string; name: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{role}</p>
      <p className="font-medium wrap-anywhere">{name || "–"}</p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
