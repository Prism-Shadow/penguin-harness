// A sheet to put together, print or save as PDF: quote, invoice, order, packing list.
// The sheet has the room and is written in place; what goes on it is chosen from the list beside it.
// Everything with print:hidden stays off the paper.
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { InfoIcon, MoreHorizontalIcon, PlusIcon } from "lucide-react";
import {
  AlertAction,
  AlertBanner,
  AlertDescription,
  AppTitleRow,
  Badge,
  Button,
  Calendar,
  Card,
  CardContent,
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
  EditableText,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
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
  ItemTitle,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
  useFormDraft,
  useGuardedClose,
  useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";
import { blank, example, fill, isBlank, withoutExample } from "./example.js";
import type { Book, Line, Product, Quote } from "./example.js";

const en = {
  quote: "Quote",
  print: "Print or PDF",
  startNew: "New",
  started: "New quote started",
  earlier: "Earlier",
  copy: "Copy as new quote",
  back: "Back to the new quote",
  bothKept: "Another window changed this quote too. Its version is under Earlier.",
  noCustomer: "No customer",
  saving: "Saving…",
  saved: "Saved",
  notSaved: "Not saved. Your entries are still here.",
  loadFailed: "The quote couldn't be loaded",
  again: "Try again",
  undo: "Undo",
  isExample: "These products and this quote are an example.",
  dropExample: "Remove the example",
  dropped: "Example removed",
  showExample: "See an example",
  example: "Example",
  products: "Products",
  search: "Search products",
  noHit: "No product with these words",
  noProducts: "No products yet",
  noProductsWhy: "Add what you sell, then put it on the quote.",
  addProduct: "Add product",
  editProduct: "Edit product",
  change: "Edit",
  remove: "Remove",
  removed: (name: string) => `"${name}" removed`,
  put: (name: string) => `Put "${name}" on the quote`,
  countOf: (name: string) => `Count of "${name}"`,
  actions: (name: string) => `More for "${name}"`,
  name: "Name",
  detail: "Size, pack or model",
  price: "Price",
  nameMissing: "Give the product a name.",
  priceMissing: "Enter a price.",
  cancel: "Cancel",
  save: "Save",
  from: "Your company",
  fromContact: "Address, phone, email",
  for: "For",
  to: "Customer",
  toContact: "Contact, address",
  number: "Number",
  date: "Date",
  until: "Valid until",
  item: "Item",
  count: "Count",
  sum: "Amount",
  noLines: "Nothing on the quote yet",
  nothingToPrint: "Put a product on the quote first",
  subtotal: "Subtotal",
  tax: (rate: string) => `Tax ${rate}`,
  taxRate: "Tax in percent",
  total: "Total",
  items: (count: number) => (count === 1 ? "1 item" : `${count} items`),
  note: "Add a note",
  signFrom: "Signature, seller",
  signTo: "Signature, customer",
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    quote: "报价单",
    print: "打印或存为 PDF",
    startNew: "新建",
    started: "已开始新报价单",
    earlier: "历史报价",
    copy: "复制为新报价",
    back: "返回新报价",
    bothKept: "另一个窗口也改了这张报价单，那一份在“历史报价”里。",
    noCustomer: "未填客户",
    saving: "正在保存…",
    saved: "已保存",
    notSaved: "没有保存，填写的内容还在。",
    loadFailed: "报价单加载失败",
    again: "重试",
    undo: "撤销",
    isExample: "这些产品和这张报价单是示例。",
    dropExample: "清空示例",
    dropped: "已清空示例",
    showExample: "看一个示例",
    example: "示例",
    products: "产品",
    search: "搜索产品",
    noHit: "没有包含这些字的产品",
    noProducts: "还没有产品",
    noProductsWhy: "先添加你卖的东西，再放到报价单上。",
    addProduct: "添加产品",
    editProduct: "修改产品",
    change: "修改",
    remove: "删除",
    removed: (name) => `已删除“${name}”`,
    put: (name) => `把“${name}”放到报价单上`,
    countOf: (name) => `“${name}”的数量`,
    actions: (name) => `“${name}”的更多操作`,
    name: "名称",
    detail: "规格、包装或型号",
    price: "单价",
    nameMissing: "请填写产品名称。",
    priceMissing: "请填写单价。",
    cancel: "取消",
    save: "保存",
    from: "你的公司",
    fromContact: "地址、电话、邮箱",
    for: "客户",
    to: "客户名称",
    toContact: "联系人、地址",
    number: "编号",
    date: "日期",
    until: "有效期至",
    item: "项目",
    count: "数量",
    sum: "金额",
    noLines: "报价单上还没有产品",
    nothingToPrint: "先把产品放到报价单上",
    subtotal: "小计",
    tax: (rate) => `税 ${rate}`,
    taxRate: "税率（%）",
    total: "合计",
    items: (count) => `${count} 项`,
    note: "添加备注",
    signFrom: "报价方签字",
    signTo: "客户签字",
  },
};

const moneyIn = (locale: KitLocale, currency: string) =>
  new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" });

/** The page's words, sums and days, in the language chosen in the app. */
function useText(currency = "USD") {
  const locale = useKitLocale();
  const money = moneyIn(locale, currency);
  return {
    t: TEXT[locale],
    locale,
    /** Takes whole cents. */
    money: (amount: number) => money.format(amount / 100),
    count: (count: number) => count.toLocaleString(locale),
    percent: (rate: number) =>
      (rate / 100).toLocaleString(locale, { style: "percent", maximumFractionDigits: 2 }),
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { dateStyle: "medium" }),
  };
}

// In whole cents, as they are shown, so that the figures on the paper add up.
const cents = (amount: number) => Math.round(Number(amount.toPrecision(15)));
/** The lines of a quote with their sums, and what it comes to. */
function reckon(quote: Quote) {
  const lines = quote.lines.map((line) => {
    const price = cents(line.price * 100);
    return { ...line, price, sum: cents(line.count * price) };
  });
  const subtotal = lines.reduce((all, line) => all + line.sum, 0);
  const tax = cents((subtotal * quote.tax) / 100);
  return { lines, subtotal, tax, total: subtotal + tax };
}
/** The number after the highest one given so far. */
function nextNumber(quotes: Quote[]) {
  const last = (each: Quote) => Number(/\d+$/.exec(each.number)?.[0] ?? 0);
  const { number } = quotes.reduce((a, b) => (last(b) > last(a) ? b : a));
  return number.replace(/\d+$/, (digits) => String(+digits + 1).padStart(digits.length, "0"));
}

type Stored = { version: number; book: Book };
/** `book` comes back when the server joined it with another window's; `moved` when that cost it its place. */
type Saved = { version: number; book?: Book; moved?: boolean };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** What was in the list before and isn't now. */
const missing = <T extends { id: string }>(before: T[], now: T[]) =>
  before.filter((one) => !now.some((each) => each.id === one.id));
/** Puts one thing back where it stood, unless it is there. */
function putBack<T extends { id: string }>(before: T[], now: T[], id: string) {
  const at = before.findIndex((one) => one.id === id);
  return at < 0 || now.some((one) => one.id === id)
    ? now
    : [...now.slice(0, at), before[at]!, ...now.slice(at)];
}

function App() {
  const { t, locale } = useText();
  const [book, setBook] = useState<Book | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState("quote");
  /** The id of the earlier quote that is open to read. */
  const [opened, setOpened] = useState<string | null>(null);
  // It saves itself. `kept` is what the server has, `refused` the book it didn't take.
  const [kept, setKept] = useState<Stored | null>(null);
  const [refused, setRefused] = useState<Book | null>(null);
  const [saving, setSaving] = useState(false);
  const latest = useRef(book);
  latest.current = book;

  /** Takes the server's book, unless something was changed here before the answer came. */
  function load() {
    const before = latest.current;
    return fetch("../api/book")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
      .then(
        (said: { version: number; book: Book | null }) => {
          if (latest.current !== before) return;
          const now = said.book ?? example(locale);
          setKept({ version: said.version, book: now });
          setBook(now);
          setFailed(false);
        },
        // With a book on screen it stays there; the next save says what is wrong.
        () => setFailed(latest.current === null),
      );
  }
  useEffect(() => void load(), []);

  /** With the book from before the changes: the server joins what two windows did. */
  const send = (sent: Book, more?: RequestInit) =>
    fetch("../api/book", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: kept!.version, base: kept!.book, book: sent }),
      ...more,
    });
  /** The message that a save was refused. One stands until a save goes through again. */
  const warning = useRef<string | null>(null);

  async function save(sent: Book) {
    setSaving(true);
    const answer = await send(sent).then(
      (said) => (said.ok ? (said.json() as Promise<Saved>) : null),
      () => null,
    );
    setSaving(false);
    if (!answer) {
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
    if (answer.moved) toast(t.bothKept);
    const { version, book: joined } = answer;
    if (joined && latest.current === sent) setBook(joined);
    // Something was typed meanwhile: with an old version the next save is joined as well.
    if (joined && latest.current !== sent) setKept({ version: -1, book: sent });
    else setKept({ version, book: joined ?? sent });
  }
  const unsaved = book !== kept?.book;
  // Half a second after the last change; whatever is typed meanwhile is another book.
  useEffect(() => {
    if (book === null || !unsaved || saving || book === refused) return;
    const soon = setTimeout(() => void save(book), 500);
    return () => clearTimeout(soon);
  }, [book, unsaved, saving, refused]);
  useEffect(() => {
    // The page closes: what stands in a field and what isn't saved yet goes out all the same.
    const leave = () => {
      (document.activeElement as HTMLElement | null)?.blur();
      // After React has taken the field's text in.
      queueMicrotask(() => {
        if (kept && latest.current !== kept.book) void send(latest.current!, { keepalive: true });
      });
    };
    // Back from another window, which may have changed the book.
    const back = () => {
      const typing = document.activeElement?.matches("input, textarea");
      if (kept && !unsaved && !saving && !typing) void load();
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("focus", back);
    };
  }, [kept, unsaved, saving]);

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
  if (book === null) return <Waiting />;

  const { quote, earlier } = book;
  const set = (part: Partial<Quote>) =>
    setBook((now) => now && { ...now, quote: { ...now.quote, ...part } });
  /** Changes at once. The way back undoes only this: what was typed since stays. */
  function change(next: Book, title: string, undo: (now: Book) => Book) {
    setBook(next);
    const id = toast.add({
      title,
      actionProps: {
        children: t.undo,
        onClick() {
          setBook((now) => now && undo(now));
          toast.close(id);
        },
      },
    });
  }
  /** The quote on the desk is finished and goes to the others; the next one may start from one. */
  function startNew(from?: Quote) {
    const { products } = book!;
    const { currency, tax, note } = quote;
    const fresh = blank(locale);
    const next = from
      ? { ...from, id: fresh.id, date: fresh.date, until: fresh.until }
      : { ...fresh, currency, tax, note, from: quote.from, fromContact: quote.fromContact };
    // With what the products are called and cost today.
    next.lines = next.lines.map((line) => ({
      ...(products.find((one) => one.id === line.id) ?? line),
      count: line.count,
    }));
    const filed = isBlank(quote, earlier[0]) ? earlier : [quote, ...earlier];
    next.number = filed.length > 0 ? nextNumber(filed) : quote.number;
    setOpened(null);
    change({ products, quote: next, earlier: filed }, t.started, (now) => {
      const others = now.earlier.filter((one) => one.id !== quote.id);
      const untouched = isBlank(now.quote, next) || same(now.quote, next);
      return { ...now, quote, earlier: untouched ? others : [now.quote, ...others] };
    });
  }
  function dropExample() {
    const next = withoutExample(book!);
    const taken = {
      products: missing(book!.products, next.products),
      earlier: missing(earlier, next.earlier),
    };
    change(next, t.dropped, (now) => ({
      products: [...now.products, ...missing(taken.products, now.products)],
      quote: now.quote.id === quote.id ? fill(now.quote, quote) : now.quote,
      earlier: [...now.earlier, ...missing(taken.earlier, now.earlier)],
    }));
  }
  function print() {
    if (quote.lines.length > 0) return window.print();
    setView("products");
    toast(t.nothingToPrint);
  }

  const finished = earlier.find((one) => one.id === opened);
  if (finished)
    return (
      <Page
        title={`${t.quote} ${finished.number}`}
        back={{ id: "back", label: t.back, onPress: () => setOpened(null) }}
        buttons={[
          { id: "copy", label: t.copy, onPress: () => startNew(finished) },
          { id: "print", label: t.print, primary: true, onPress: () => window.print() },
        ]}
      >
        <main className="min-h-0 flex-1 overflow-y-auto bg-muted p-4 @container md:p-8 print:overflow-visible print:bg-transparent print:p-0">
          <Sheet quote={finished} />
        </main>
      </Page>
    );

  return (
    <Page
      title={t.quote}
      status={book === refused ? t.notSaved : unsaved ? t.saving : kept!.version ? t.saved : ""}
      buttons={[
        ...(book === refused
          ? [{ id: "again", label: t.again, onPress: () => setRefused(null) }]
          : []),
        ...(earlier.length > 0
          ? [
              {
                id: "earlier",
                label: t.earlier,
                menu: [
                  earlier.map((one, at) => ({
                    id: `earlier-${at}`,
                    label: [
                      one.number,
                      one.to || t.noCustomer,
                      moneyIn(locale, one.currency).format(reckon(one).total / 100),
                    ].join(" · "),
                    onPress: () => setOpened(one.id),
                  })),
                ],
              },
            ]
          : []),
        { id: "new", label: t.startNew, onPress: () => startNew() },
        { id: "print", label: t.print, primary: true, onPress: print },
      ]}
    >
      {book.products.some((one) => one.example) ? (
        <AlertBanner className="print:hidden">
          <InfoIcon />
          <AlertDescription>{t.isExample}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={dropExample}>
              {t.dropExample}
            </Button>
          </AlertAction>
        </AlertBanner>
      ) : null}
      {/* Side by side where both have room, else one of the two. On paper only the sheet. */}
      <div className="@container flex min-h-0 flex-1 flex-col print:block">
        <Segmented
          value={view}
          onValueChange={setView}
          aria-label={t.quote}
          className="mx-4 my-3 @4xl:hidden print:hidden"
        >
          <SegmentedItem value="products">{t.products}</SegmentedItem>
          <SegmentedItem value="quote">{t.quote}</SegmentedItem>
        </Segmented>
        <div className="flex min-h-0 flex-1 print:block">
          <aside
            className={cn(
              "min-h-0 w-full flex-col @4xl:flex @4xl:w-96 @4xl:border-r print:hidden",
              view === "products" ? "flex" : "hidden",
            )}
          >
            <Products book={book} setBook={setBook} change={change} />
            <Sum quote={quote} className="@max-4xl:hidden" />
          </aside>
          <main
            className={cn(
              "min-h-0 min-w-0 flex-1 overflow-y-auto border-t p-4 @4xl:block @4xl:border-t-0 @4xl:bg-muted @4xl:p-8 print:block print:overflow-visible print:border-t-0 print:bg-transparent print:p-0",
              view === "quote" ? "block" : "hidden",
            )}
          >
            <Sheet quote={quote} set={set} />
          </main>
        </div>
        <Sum quote={quote} className="@4xl:hidden" />
      </div>
    </Page>
  );
}

/** What can go on the quote: a press puts it there, the count is set where it stands. */
function Products({
  book,
  setBook,
  change,
}: {
  book: Book;
  setBook: (book: Book) => void;
  change: (book: Book, title: string, undo: (now: Book) => Book) => void;
}) {
  const { products, quote } = book;
  const { t, locale, money } = useText(quote.currency);
  const [words, setWords] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const wanted = words.trim().toLowerCase();
  // Also what is on the quote and no longer among the products: it can be taken off here.
  const gone: Product[] = missing<Product>(quote.lines, products);
  const shown = [...gone, ...products].filter((one) =>
    `${one.name} ${one.detail}`.toLowerCase().includes(wanted),
  );

  const setLines = (lines: Line[]) => setBook({ ...book, quote: { ...quote, lines } });
  const setCount = (id: string, count: number) =>
    setLines(quote.lines.map((line) => (line.id === id ? { ...line, count } : line)));
  /** The button that was pressed is gone: the one in its place takes the keys. */
  const focus = (id: string) =>
    requestAnimationFrame(() => document.getElementById(id)?.focus({ preventScroll: true }));
  function put(product: Product) {
    setLines([...quote.lines, { ...product, count: 1 }]);
    focus(`count-${product.id}`);
  }
  function takeOff(id: string) {
    setLines(quote.lines.filter((line) => line.id !== id));
    focus(`put-${id}`);
  }
  function remove(product: Product) {
    const without = <T extends Product>(list: T[]) => list.filter((one) => one.id !== product.id);
    const lines = without(quote.lines);
    change(
      { ...book, products: without(products), quote: { ...quote, lines } },
      t.removed(product.name),
      (now) => ({
        ...now,
        products: putBack(products, now.products, product.id),
        quote:
          now.quote.id === quote.id
            ? { ...now.quote, lines: putBack(quote.lines, now.quote.lines, product.id) }
            : now.quote,
      }),
    );
  }
  /** A changed product changes on this quote too. The earlier ones stay as they are. */
  function saveProduct({ id, name, detail, price }: Draft) {
    const product: Product = { id: id || crypto.randomUUID(), name, detail, price: price ?? 0 };
    const lines = quote.lines.map((line) =>
      line.id === id ? { ...product, count: line.count } : line,
    );
    setBook({
      ...book,
      products: products.some((each) => each.id === id)
        ? products.map((each) => (each.id === id ? product : each))
        : [product, ...products],
      quote: { ...quote, lines },
    });
  }

  return (
    <>
      {products.length + gone.length === 0 ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>{t.noProducts}</EmptyTitle>
            <EmptyDescription>{t.noProductsWhy}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => setDraft(NEW)}>
              {t.addProduct}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                const shown = example(locale);
                setBook({ ...book, products: shown.products, quote: fill(quote, shown.quote) });
              }}
            >
              {t.showExample}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <div className="flex gap-2 p-4 pb-2">
            <SearchInput
              className="flex-1"
              placeholder={t.search}
              value={words}
              onValueChange={setWords}
            />
            <Button
              variant="outline"
              size="icon"
              aria-label={t.addProduct}
              onClick={() => setDraft(NEW)}
            >
              <PlusIcon />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
            <ItemGroup flush aria-label={t.products}>
              {shown.map((one) => {
                const line = quote.lines.find((each) => each.id === one.id);
                return (
                  <Item key={one.id} size="sm">
                    <ItemContent>
                      <ItemTitle lines={2}>{one.name}</ItemTitle>
                      <ItemDescription>
                        <span className="whitespace-nowrap text-foreground tabular-nums">
                          {money(cents(one.price * 100))}
                        </span>
                        {one.detail ? ` · ${one.detail}` : null}
                      </ItemDescription>
                    </ItemContent>
                    <ItemActions>
                      {line ? (
                        <NumberInput
                          className="w-32"
                          min={0}
                          format={{ maximumFractionDigits: 3, useGrouping: false }}
                          value={line.count}
                          onValueChange={(count) => setCount(one.id, count ?? 0)}
                          onValueCommitted={(count) => {
                            if (!count) takeOff(one.id);
                          }}
                        >
                          <NumberInputGroup>
                            <NumberInputDecrement />
                            <NumberInputInput
                              id={`count-${one.id}`}
                              aria-label={t.countOf(one.name)}
                            />
                            <NumberInputIncrement />
                          </NumberInputGroup>
                        </NumberInput>
                      ) : (
                        <Button
                          id={`put-${one.id}`}
                          variant="outline"
                          size="icon"
                          aria-label={t.put(one.name)}
                          onClick={() => put(one)}
                        >
                          <PlusIcon />
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button variant="ghost" size="icon" aria-label={t.actions(one.name)} />
                          }
                        >
                          <MoreHorizontalIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setDraft(one)}>
                            {t.change}
                          </DropdownMenuItem>
                          <DropdownMenuItem variant="destructive" onClick={() => remove(one)}>
                            {t.remove}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </ItemActions>
                  </Item>
                );
              })}
            </ItemGroup>
            {shown.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">{t.noHit}</p>
            ) : null}
          </div>
        </>
      )}
      {draft ? <ProductForm start={draft} save={saveProduct} close={() => setDraft(null)} /> : null}
    </>
  );
}

type Draft = Omit<Product, "price"> & { price: number | null };
const NEW: Draft = { id: "", name: "", detail: "", price: null };

/** The form for a new product and for a change. Pressing Save says what is missing. */
function ProductForm(props: { start: Draft; save: (one: Draft) => void; close: () => void }) {
  const { t } = useText();
  const { draft, patch, scope } = useFormDraft(props.start);
  const [pressed, setPressed] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  const price = useRef<HTMLInputElement>(null);
  // Asks first when something typed would be lost.
  const leave = useGuardedClose(props.close, scope);
  const noName = pressed && !draft.name.trim();
  const noPrice = pressed && draft.price === null;

  function submit(event: FormEvent) {
    event.preventDefault();
    setPressed(true);
    if (!draft.name.trim()) return name.current?.focus();
    if (draft.price === null) return price.current?.focus();
    props.save({ ...draft, name: draft.name.trim() });
    props.close();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.id ? t.editProduct : t.addProduct}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id="product" noValidate onSubmit={submit}>
            <FieldGroup>
              <Field data-invalid={noName || undefined}>
                <FieldLabel htmlFor="name">{t.name}</FieldLabel>
                <Input
                  id="name"
                  ref={name}
                  value={draft.name}
                  onChange={(event) => patch({ name: event.target.value })}
                  aria-invalid={noName}
                />
                {noName ? <FieldError>{t.nameMissing}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="detail" optional>
                  {t.detail}
                </FieldLabel>
                <Input
                  id="detail"
                  value={draft.detail}
                  onChange={(event) => patch({ detail: event.target.value })}
                />
              </Field>
              <Field data-invalid={noPrice || undefined}>
                <FieldLabel htmlFor="price">{t.price}</FieldLabel>
                <NumberInput
                  min={0}
                  format={{ minimumFractionDigits: 2, maximumFractionDigits: 2 }}
                  value={draft.price}
                  onValueChange={(value) => patch({ price: value })}
                >
                  <NumberInputGroup>
                    <NumberInputDecrement />
                    <NumberInputInput id="price" ref={price} aria-invalid={noPrice} />
                    <NumberInputIncrement />
                  </NumberInputGroup>
                </NumberInput>
                {noPrice ? <FieldError>{t.priceMissing}</FieldError> : null}
              </Field>
            </FieldGroup>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={leave}>
            {t.cancel}
          </Button>
          <Button type="submit" form="product">
            {t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The quote as it comes out of the printer. With `set` its words are changed where they stand. */
function Sheet({ quote, set }: { quote: Quote; set?: (part: Partial<Quote>) => void }) {
  const { t, money, count, percent } = useText(quote.currency);
  const { lines, subtotal, tax, total } = reckon(quote);
  /** Text of the quote. While it is empty it says what belongs there, but not on paper. */
  const write = (
    key: "number" | "from" | "fromContact" | "to" | "toContact" | "note",
    words: string,
    className = "",
  ) =>
    set ? (
      <EditableText
        allowEmpty
        value={quote[key]}
        onValueChange={(text) => set({ [key]: text.trim() })}
        placeholder={words}
        aria-label={words}
        className={cn(className, quote[key] ? "" : "print:hidden")}
      />
    ) : (
      <span className={cn("max-w-full wrap-anywhere", className)}>{quote[key]}</span>
    );
  const small = "text-sm text-muted-foreground";

  return (
    <Card className="mx-auto w-full max-w-3xl print:max-w-none print:ring-0">
      <CardContent className="@container">
        <div className="flex flex-col gap-8 @lg:p-6 print:p-0">
          <header className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
            <div className="flex min-w-0 flex-col items-start gap-1">
              {write("from", t.from, "text-lg font-semibold")}
              {write("fromContact", t.fromContact, small)}
            </div>
            <div className="flex items-start gap-3">
              {lines.some((line) => line.example) ? (
                <Badge variant="outline" className="mt-2">
                  {t.example}
                </Badge>
              ) : null}
              <div className="flex flex-col items-start gap-1">
                <h2 className="text-3xl font-semibold">{t.quote}</h2>
                {write("number", t.number, "text-muted-foreground tabular-nums")}
              </div>
            </div>
          </header>

          <div className="grid gap-x-8 gap-y-4 border-t pt-4 @lg:grid-cols-[1fr_auto]">
            <div
              className={cn(
                "flex min-w-0 flex-col items-start gap-1",
                quote.to || quote.toContact ? "" : set ? "print:hidden" : "hidden",
              )}
            >
              <span className={small}>{t.for}</span>
              {write("to", t.to, "text-lg font-semibold")}
              {write("toContact", t.toContact, small)}
            </div>
            <div className="flex flex-wrap gap-x-8 gap-y-4">
              <Day label={t.date} value={quote.date} onChange={set && ((date) => set({ date }))} />
              <Day
                label={t.until}
                value={quote.until}
                onChange={set && ((until) => set({ until }))}
              />
            </div>
          </div>

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t.item}</TableHead>
                <TableHead className="text-right @max-lg:hidden">{t.count}</TableHead>
                <TableHead className="text-right @max-lg:hidden">{t.price}</TableHead>
                <TableHead className="text-right">{t.sum}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lines.map((line) => (
                <TableRow key={line.id} className="break-inside-avoid">
                  <TableCell wrap>
                    <span className="font-medium">{line.name}</span>
                    <div className={small}>{line.detail}</div>
                    {/* On a phone the count and the price stand under the name. */}
                    <div className={cn(small, "tabular-nums @lg:hidden")}>
                      {count(line.count)} ×{" "}
                      <span className="whitespace-nowrap">{money(line.price)}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums @max-lg:hidden">
                    {count(line.count)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums @max-lg:hidden">
                    {money(line.price)}
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">
                    {money(line.sum)}
                  </TableCell>
                </TableRow>
              ))}
              {lines.length === 0 ? (
                <TableRow>
                  <TableCell wrap colSpan={4} className="py-8 text-center text-muted-foreground">
                    {t.noLines}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>

          <div className="flex w-full max-w-xs flex-col gap-2 self-end px-2 break-inside-avoid tabular-nums">
            <div className="flex items-center justify-between gap-4">
              <span>{t.subtotal}</span>
              <span>{money(subtotal)}</span>
            </div>
            <div
              className={cn(
                "flex items-center justify-between gap-4",
                quote.tax ? "" : set ? "print:hidden" : "hidden",
              )}
            >
              {set ? (
                <Popover>
                  <PopoverTrigger render={<Button variant="link" />}>
                    {t.tax(percent(quote.tax))}
                  </PopoverTrigger>
                  <PopoverContent align="start" aria-label={t.taxRate}>
                    <Field>
                      <FieldLabel htmlFor="tax">{t.taxRate}</FieldLabel>
                      <NumberInput
                        id="tax"
                        min={0}
                        max={100}
                        format={{ maximumFractionDigits: 2 }}
                        value={quote.tax}
                        onValueChange={(rate) => set({ tax: rate ?? 0 })}
                      />
                    </Field>
                  </PopoverContent>
                </Popover>
              ) : (
                <span>{t.tax(percent(quote.tax))}</span>
              )}
              <span>{money(tax)}</span>
            </div>
            {/* A border: a Separator is a background, and those aren't printed. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-t pt-2">
              <span className="font-medium">{t.total}</span>
              <span className="ml-auto min-w-0 text-xl font-semibold wrap-anywhere @sm:text-2xl @lg:text-3xl">
                {money(total)}
              </span>
            </div>
          </div>

          {write("note", t.note, small)}

          <footer className="grid break-inside-avoid grid-cols-2 gap-8 pt-12">
            {[t.signFrom, t.signTo].map((who) => (
              <div key={who} className={cn("border-t pt-2", small)}>
                {who}
              </div>
            ))}
          </footer>
        </div>
      </CardContent>
    </Card>
  );
}

/** A day on the sheet: a press opens the calendar. */
function Day(props: { label: string; value: string; onChange?: (day: string) => void }) {
  const { day } = useText();
  const [open, setOpen] = useState(false);
  const chosen = new Date(`${props.value}T00:00`);
  return (
    <div className="flex flex-col items-start gap-1">
      <span className="text-sm text-muted-foreground">{props.label}</span>
      {props.onChange ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger render={<Button variant="link" />}>{day(props.value)}</PopoverTrigger>
          <PopoverContent align="end" aria-label={props.label}>
            <Calendar
              mode="single"
              required
              selected={chosen}
              defaultMonth={chosen}
              onSelect={(date: Date) => {
                props.onChange!(date.toLocaleDateString("sv"));
                setOpen(false);
              }}
            />
          </PopoverContent>
        </Popover>
      ) : (
        <span className="text-sm font-medium">{day(props.value)}</span>
      )}
    </div>
  );
}

/** The total stays in sight: under the list, and on a phone under both views. */
function Sum({ quote, className }: { quote: Quote; className: string }) {
  const { t, money } = useText(quote.currency);
  const { lines, total } = reckon(quote);
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 border-t px-4 py-3 print:hidden",
        className,
      )}
    >
      <span className="text-sm text-muted-foreground">
        {t.total} · {t.items(lines.length)}
      </span>
      <span className="ml-auto text-xl font-semibold tabular-nums">{money(total)}</span>
    </div>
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
      <div
        aria-busy="true"
        className="flex animate-in flex-col gap-6 p-4 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        {[1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-10 w-full" />
        ))}
      </div>
    </Page>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
