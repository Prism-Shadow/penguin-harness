// A list people add to, change and search: orders, contacts, stock, tasks.
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { MoreHorizontalIcon, PackageIcon } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AppTitleRow,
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
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  PageFrame,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Status,
  Textarea,
  toast,
  useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Order = { id: string; name: string; amount: number; due: string; note: string; done: boolean };
type Draft = Omit<Order, "id" | "amount"> & { id?: string; amount: number | null };

const NEW: Draft = { name: "", amount: null, due: "", note: "", done: false };

const en = {
  orders: "Orders",
  open: (count: number) => `${count} open`,
  search: "Search orders",
  add: "New order",
  edit: "Edit order",
  which: "Which orders",
  all: "All",
  stillOpen: "Open",
  done: "Done",
  due: (day: string) => `Due ${day}`,
  actions: (name: string) => `Actions: ${name}`,
  change: "Edit",
  markDone: "Mark as done",
  openAgain: "Open again",
  remove: "Delete",
  removeAsk: (name: string) => `Delete the order of ${name}?`,
  forGood: "This can't be undone.",
  cancel: "Cancel",
  save: "Save",
  saving: "Saving…",
  discardAsk: "Discard unsaved changes?",
  discard: "Discard",
  keepEditing: "Keep editing",
  empty: "No orders yet",
  emptyHint: "Add one to see what is due and what it is worth.",
  noMatch: (query: string) => (query ? `No order matches “${query}”` : "No orders here"),
  showAll: "Show all",
  loadFailed: "The orders couldn't be loaded",
  again: "Try again",
  notSaved: "The order wasn't saved. Try again.",
  notRemoved: "The order wasn't deleted. Try again.",
  customer: "Customer",
  amount: "Amount in dollars",
  dueDay: "Due",
  note: "Note",
  // What the handler refuses, by the code it answers with.
  refused: { name: "Enter a customer.", amount: "Enter an amount, 0 or more." },
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    orders: "订单",
    open: (count) => `${count} 个未完成`,
    search: "搜索订单",
    add: "新建订单",
    edit: "编辑订单",
    which: "显示哪些订单",
    all: "全部",
    stillOpen: "未完成",
    done: "已完成",
    due: (day) => `${day}到期`,
    actions: (name) => `操作：${name}`,
    change: "编辑",
    markDone: "标为已完成",
    openAgain: "重新打开",
    remove: "删除",
    removeAsk: (name) => `删除${name}的订单？`,
    forGood: "删除后无法恢复。",
    cancel: "取消",
    save: "保存",
    saving: "正在保存…",
    discardAsk: "放弃未保存的更改？",
    discard: "放弃",
    keepEditing: "继续编辑",
    empty: "还没有订单",
    emptyHint: "添加后，可以在这里看到到期日和金额。",
    noMatch: (query) => (query ? `没有符合“${query}”的订单` : "这里没有订单"),
    showAll: "显示全部",
    loadFailed: "订单加载失败",
    again: "重试",
    notSaved: "订单没有保存，请重试。",
    notRemoved: "订单没有删除，请重试。",
    customer: "客户",
    amount: "金额（美元）",
    dueDay: "到期日",
    note: "备注",
    refused: { name: "请填写客户。", amount: "请填写金额，不能小于 0。" },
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
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { dateStyle: "medium" }),
  };
}

/** Asks the handler; what it refuses comes back as an error that carries its code. */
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
  const { t, money, day } = useText();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState("all");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [leaving, setLeaving] = useState<Order | null>(null);
  const search = useRef<HTMLInputElement>(null);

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
      // The row that had the keyboard's place is gone.
      search.current?.focus();
    } catch {
      toast.add({ title: t.notRemoved });
    }
  }

  if (failed)
    return (
      <Page title={t.orders}>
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
  if (orders === null) return <Waiting />;

  const shown = orders.filter(
    (order) =>
      (show === "all" || order.done === (show === "done")) &&
      `${order.name} ${order.note}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <Page
      title={t.orders}
      status={orders.length > 0 ? t.open(orders.filter((order) => !order.done).length) : ""}
      buttons={[{ id: "add", label: t.add, primary: true, onPress: () => setDraft(NEW) }]}
      disabled={draft !== null || leaving !== null}
    >
      <PageFrame>
        {orders.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <PackageIcon />
              </EmptyMedia>
              <EmptyTitle>{t.empty}</EmptyTitle>
              <EmptyDescription>{t.emptyHint}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented value={show} onValueChange={setShow} aria-label={t.which}>
                <SegmentedItem value="all">{t.all}</SegmentedItem>
                <SegmentedItem value="open">{t.stillOpen}</SegmentedItem>
                <SegmentedItem value="done">{t.done}</SegmentedItem>
              </Segmented>
              <div className="w-full sm:w-60">
                <SearchInput
                  ref={search}
                  placeholder={t.search}
                  value={query}
                  onValueChange={setQuery}
                />
              </div>
            </div>
            {shown.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyTitle>{t.noMatch(query.trim())}</EmptyTitle>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="outline" onClick={() => (setQuery(""), setShow("all"))}>
                    {t.showAll}
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              // Out by a row's own padding, so that names stand under the title.
              <div className="-mx-3">
                <ItemGroup>
                  {shown.map((order, i) => (
                    <Fragment key={order.id}>
                      {i > 0 ? <ItemSeparator /> : null}
                      <Item>
                        <ItemContent>
                          <ItemTitle>{order.name}</ItemTitle>
                          <ItemDescription>
                            {[order.due && t.due(day(order.due)), order.note]
                              .filter(Boolean)
                              .join(" · ")}
                          </ItemDescription>
                        </ItemContent>
                        <ItemContent className="items-end">
                          <span className="tabular-nums">{money(order.amount)}</span>
                          {order.done ? <Status status="success">{t.done}</Status> : null}
                        </ItemContent>
                        <ItemActions>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={t.actions(order.name)}
                                />
                              }
                            >
                              <MoreHorizontalIcon />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => setDraft(order)}>
                                {t.change}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() =>
                                  void save({ ...order, done: !order.done }).catch(() =>
                                    toast.add({ title: t.notSaved }),
                                  )
                                }
                              >
                                {order.done ? t.openAgain : t.markDone}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => setLeaving(order)}
                              >
                                {t.remove}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </ItemActions>
                      </Item>
                    </Fragment>
                  ))}
                </ItemGroup>
              </div>
            )}
          </div>
        )}

        {draft ? <OrderForm start={draft} save={save} close={() => setDraft(null)} /> : null}

        <AlertDialog open={leaving !== null} onOpenChange={(open) => !open && setLeaving(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t.removeAsk(leaving?.name ?? "")}</AlertDialogTitle>
              <AlertDialogDescription>{t.forGood}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => leaving && void remove(leaving)}
              >
                {t.remove}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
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
    <Page title={t.orders}>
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

/** The form for a new order and for a change. Pressing Save says what is missing. */
function OrderForm(props: {
  start: Draft;
  save: (order: Draft) => Promise<void>;
  close: () => void;
}) {
  const { t } = useText();
  const [draft, setDraft] = useState(props.start);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const [asking, setAsking] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const amount = useRef<HTMLInputElement>(null);
  /** Nothing is taken while it saves: the form closes then, and would lose it. */
  const set = (part: Partial<Draft>) => {
    if (!busy) setDraft((now) => ({ ...now, ...part }));
  };

  /** Closes the form, and asks first when something typed would be lost. */
  function leave() {
    if (busy) return;
    if (JSON.stringify(draft) === JSON.stringify(props.start)) props.close();
    else setAsking(true);
  }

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
      const code = error instanceof Error ? error.message : "";
      setRefusal(code in t.refused ? t.refused[code as keyof typeof t.refused] : t.notSaved);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.id ? t.edit : t.add}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id="order" noValidate onSubmit={(event) => void submit(event)}>
            <FieldGroup>
              <Field data-invalid={pressed && noName ? true : undefined}>
                <FieldLabel htmlFor="name">{t.customer}</FieldLabel>
                <Input
                  id="name"
                  ref={name}
                  value={draft.name}
                  onChange={(event) => set({ name: event.target.value })}
                  aria-invalid={pressed && noName}
                />
                {pressed && noName ? <FieldError>{t.refused.name}</FieldError> : null}
              </Field>
              <Field data-invalid={pressed && noAmount ? true : undefined}>
                <FieldLabel htmlFor="amount">{t.amount}</FieldLabel>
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
                {pressed && noAmount ? <FieldError>{t.refused.amount}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="due" optional>
                  {t.dueDay}
                </FieldLabel>
                <DatePicker id="due" value={draft.due} onValueChange={(due) => set({ due })} />
              </Field>
              <Field>
                <FieldLabel htmlFor="note" optional>
                  {t.note}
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
          <Button variant="outline" onClick={leave} disabled={busy}>
            {t.cancel}
          </Button>
          <Button type="submit" form="order" disabled={busy}>
            {busy ? t.saving : t.save}
          </Button>
        </DialogFooter>
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t.discardAsk}</AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t.keepEditing}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={props.close}>
                {t.discard}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
