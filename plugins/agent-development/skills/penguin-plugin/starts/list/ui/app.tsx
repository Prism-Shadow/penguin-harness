// A list people add to, change and search: orders, contacts, stock, tasks.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { MoreHorizontalIcon, PackageIcon, PlusIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  InsetGroup,
  InsetGroupContent,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  SearchInput,
  Segmented,
  SegmentedItem,
  Spinner,
  Status,
  Textarea,
  toast,
} from "@prismshadow/penguin-kit";

type Order = { id: string; name: string; amount: number; due: string; note: string; done: boolean };
type Draft = Omit<Order, "id" | "amount"> & { id?: string; amount: number | null };

const NEW: Draft = { name: "", amount: null, due: "", note: "", done: false };
const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
const dayName = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });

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
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState("all");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [leaving, setLeaving] = useState<Order | null>(null);

  const load = () =>
    ask<{ orders: Order[] }>("GET", "/orders").then(
      (said) => (setOrders(said.orders), setFailed(false)),
      () => setFailed(true),
    );
  useEffect(() => void load(), []);

  async function save(order: Draft) {
    await ask(order.id ? "PUT" : "POST", order.id ? `/orders/${order.id}` : "/orders", order);
    await load();
  }
  async function remove(order: Order) {
    setLeaving(null);
    try {
      await ask("DELETE", `/orders/${order.id}`);
      await load();
    } catch (error) {
      toast.add({ title: "The order wasn't deleted", description: String(error) });
    }
  }

  if (failed)
    return (
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyTitle>The orders couldn't be loaded</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void load()}>Try again</Button>
        </EmptyContent>
      </Empty>
    );
  if (orders === null) return <Spinner className="m-6" />;

  const shown = orders.filter(
    (order) =>
      (show === "all" || order.done === (show === "done")) &&
      `${order.name} ${order.note}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const add = (
    <Button onClick={() => setDraft(NEW)}>
      <PlusIcon />
      New order
    </Button>
  );

  return (
    <PageFrame>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Orders</PageHeaderTitle>
          {orders.length > 0 ? (
            <PageHeaderDescription>
              {orders.filter((order) => !order.done).length} open
            </PageHeaderDescription>
          ) : null}
        </PageHeaderContent>
        {orders.length > 0 ? (
          <PageHeaderActions>
            <SearchInput placeholder="Search orders" value={query} onValueChange={setQuery} />
            {add}
          </PageHeaderActions>
        ) : null}
      </PageHeader>

      {orders.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <PackageIcon />
            </EmptyMedia>
            <EmptyTitle>No orders yet</EmptyTitle>
            <EmptyDescription>Add one to see what is due and what it is worth.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{add}</EmptyContent>
        </Empty>
      ) : (
        <div className="flex flex-col gap-4">
          <Segmented value={show} onValueChange={setShow} aria-label="Which orders">
            <SegmentedItem value="all">All</SegmentedItem>
            <SegmentedItem value="open">Open</SegmentedItem>
            <SegmentedItem value="done">Done</SegmentedItem>
          </Segmented>
          {shown.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No order matches</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => (setQuery(""), setShow("all"))}>
                  Show all
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <InsetGroup>
              <InsetGroupContent>
                {shown.map((order) => (
                  <Item key={order.id}>
                    <ItemContent>
                      <ItemTitle>{order.name}</ItemTitle>
                      <ItemDescription>
                        {[order.due && `Due ${dayName(order.due)}`, order.note]
                          .filter(Boolean)
                          .join(" · ")}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {order.done ? <Status status="success">Done</Status> : null}
                      <span className="tabular-nums">{money.format(order.amount)}</span>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Actions: ${order.name}`}
                            />
                          }
                        >
                          <MoreHorizontalIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setDraft(order)}>Edit</DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() =>
                              void save({ ...order, done: !order.done }).catch((error) =>
                                toast.add({ title: "Not saved", description: String(error) }),
                              )
                            }
                          >
                            {order.done ? "Open again" : "Mark as done"}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onClick={() => setLeaving(order)}>
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </ItemActions>
                  </Item>
                ))}
              </InsetGroupContent>
            </InsetGroup>
          )}
        </div>
      )}

      {draft ? <OrderForm start={draft} save={save} close={() => setDraft(null)} /> : null}

      <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the order of {leaving?.name}?</AlertDialogTitle>
            <AlertDialogDescription>This can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => leaving && void remove(leaving)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageFrame>
  );
}

/** The form for a new order and for a change. Pressing Save says what is missing. */
function OrderForm(props: {
  start: Draft;
  save: (order: Draft) => Promise<void>;
  close: () => void;
}) {
  const [draft, setDraft] = useState(props.start);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const name = useRef<HTMLInputElement>(null);
  const amount = useRef<HTMLInputElement>(null);
  const set = (part: Partial<Draft>) => setDraft((now) => ({ ...now, ...part }));

  const noName = !draft.name.trim();
  const noAmount = draft.amount === null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPressed(true);
    if (noName) return name.current?.focus();
    if (noAmount) return amount.current?.focus();
    setBusy(true);
    try {
      await props.save(draft);
      props.close();
    } catch (error) {
      setRefusal(error instanceof Error ? error.message : String(error));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && props.close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.id ? "Edit order" : "New order"}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id="order" noValidate onSubmit={(event) => void submit(event)}>
            <FieldGroup>
              <Field data-invalid={pressed && noName ? true : undefined}>
                <FieldLabel htmlFor="name">Customer</FieldLabel>
                <Input
                  id="name"
                  ref={name}
                  value={draft.name}
                  onChange={(event) => set({ name: event.target.value })}
                  aria-invalid={pressed && noName}
                />
                {pressed && noName ? <FieldError>Enter a customer.</FieldError> : null}
              </Field>
              <Field data-invalid={pressed && noAmount ? true : undefined}>
                <FieldLabel htmlFor="amount">Amount in dollars</FieldLabel>
                <NumberInput
                  min={0}
                  value={draft.amount}
                  onValueChange={(value) => set({ amount: value })}
                >
                  <NumberInputGroup>
                    <NumberInputDecrement />
                    <NumberInputInput id="amount" ref={amount} aria-invalid={pressed && noAmount} />
                    <NumberInputIncrement />
                  </NumberInputGroup>
                </NumberInput>
                {pressed && noAmount ? <FieldError>Enter an amount, 0 or more.</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="due" optional>
                  Due
                </FieldLabel>
                <DatePicker id="due" value={draft.due} onValueChange={(due) => set({ due })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="note" optional>
                  Note
                </FieldLabel>
                <Textarea
                  id="note"
                  value={draft.note}
                  onChange={(event) => set({ note: event.target.value })}
                />
              </Field>
              {refusal ? <FieldError>{refusal}</FieldError> : null}
            </FieldGroup>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={props.close}>
            Cancel
          </Button>
          <Button type="submit" form="order" disabled={busy}>
            {busy ? <Spinner /> : null}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
