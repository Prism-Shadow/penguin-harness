// A sheet to fill in, print or save as PDF: quote, invoice, certificate, packing list.
// Everything with print:hidden stays off the paper.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { PlusIcon, PrinterIcon, Trash2Icon } from "lucide-react";
import {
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
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  toast,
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
const dayName = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { dateStyle: "long" });
const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

function App() {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(true);

  const load = () =>
    fetch("../api/quote")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
      .then(
        (said: { quote: Quote | null }) => (setQuote(said.quote ?? blank()), setFailed(false)),
        () => setFailed(true),
      );
  useEffect(() => void load(), []);

  if (failed)
    return (
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyTitle>The quote couldn't be loaded</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void load()}>Try again</Button>
        </EmptyContent>
      </Empty>
    );
  if (quote === null) return <Spinner className="m-6" />;

  const set = (part: Partial<Quote>) => (setQuote({ ...quote, ...part }), setSaved(false));
  const setLine = (id: string, part: Partial<Line>) =>
    set({ lines: quote.lines.map((one) => (one.id === id ? { ...one, ...part } : one)) });
  async function save() {
    const answer = await fetch("../api/quote", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(quote),
    }).catch(() => null);
    if (answer?.ok) setSaved(true);
    else toast.add({ title: "Not saved", description: "Your entries are still here. Try again." });
  }

  return (
    <PageFrame>
      <PageHeader className="print:hidden">
        <PageHeaderContent>
          <PageHeaderTitle>Quote</PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="outline" onClick={() => window.print()}>
            <PrinterIcon />
            Print or save as PDF
          </Button>
          <Button disabled={saved} onClick={() => void save()}>
            {saved ? "Saved" : "Save"}
          </Button>
        </PageHeaderActions>
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-2 print:block">
        <div className="flex flex-col gap-6 print:hidden">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="from">From</FieldLabel>
              <Input
                id="from"
                value={quote.from}
                onChange={(event) => set({ from: event.target.value })}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="to">To</FieldLabel>
              <Input
                id="to"
                value={quote.to}
                onChange={(event) => set({ to: event.target.value })}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="number">Number</FieldLabel>
                <Input
                  id="number"
                  value={quote.number}
                  onChange={(event) => set({ number: event.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="date">Date</FieldLabel>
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
              <SectionTitle>Lines</SectionTitle>
              <SectionAction>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => set({ lines: [...quote.lines, line()] })}
                >
                  <PlusIcon />
                  Add line
                </Button>
              </SectionAction>
            </SectionHeader>
            <SectionContent className="flex flex-col gap-6">
              {quote.lines.map((one, i) => (
                <div key={one.id} className="flex flex-col gap-2">
                  <div className="flex gap-2">
                    <Input
                      aria-label={`What, line ${i + 1}`}
                      placeholder="What"
                      value={one.what}
                      onChange={(event) => setLine(one.id, { what: event.target.value })}
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove line ${i + 1}`}
                      onClick={() => set({ lines: quote.lines.filter((x) => x.id !== one.id) })}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Field>
                      <FieldLabel htmlFor={`count-${one.id}`}>Count</FieldLabel>
                      <NumberInput
                        id={`count-${one.id}`}
                        min={0}
                        value={one.count}
                        onValueChange={(count) => setLine(one.id, { count: count ?? 0 })}
                      />
                    </Field>
                    <Field>
                      <FieldLabel htmlFor={`price-${one.id}`}>Price in dollars</FieldLabel>
                      <NumberInput
                        id={`price-${one.id}`}
                        min={0}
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
              Note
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
  );
}

/** What comes out of the printer, and what the reader sees beside the form while typing. */
function Paper({ quote }: { quote: Quote }) {
  const total = quote.lines.reduce((sum, one) => sum + one.count * one.price, 0);
  return (
    <Card className="self-start print:ring-0">
      <CardContent className="flex flex-col gap-6">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-xl font-semibold">Quote {quote.number}</h2>
          <span>{dayName(quote.date)}</span>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Party role="From" name={quote.from} />
          <Party role="To" name={quote.to} />
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>What</TableHead>
              <TableHead className="text-right">Count</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Sum</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {quote.lines.map((one) => (
              <TableRow key={one.id}>
                <TableCell className="whitespace-normal">{one.what || "–"}</TableCell>
                <TableCell className="text-right tabular-nums">{one.count}</TableCell>
                <TableCell className="text-right tabular-nums">{money.format(one.price)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {money.format(one.count * one.price)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell colSpan={3}>Total</TableCell>
              <TableCell className="text-right tabular-nums">{money.format(total)}</TableCell>
            </TableRow>
          </TableFooter>
        </Table>
        {quote.note ? <p className="whitespace-pre-wrap">{quote.note}</p> : null}
      </CardContent>
    </Card>
  );
}

function Party({ role, name }: { role: string; name: string }) {
  return (
    <div>
      <p className="text-sm text-muted-foreground">{role}</p>
      <p className="font-medium">{name || "–"}</p>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
