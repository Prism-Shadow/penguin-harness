// A list with a search, a filter and actions on several rows at once.
// Take it for expenses, orders, files, contacts: whatever people look up, or tidy up by the dozen.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Expense`, `KINDS`, what a row shows, the two actions and TEXT; delete `Example`.
// How it behaves: kit/flows/search-and-filter.md, kit/flows/destructive-actions.md.
import { useRef, useState } from "react";
// prettier-ignore
import { AppWindowIcon, CircleAlertIcon, PaperclipIcon, ReceiptIcon, TrainIcon, UtensilsIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, Checkbox, ConfirmDialog, Empty, EmptyContent, EmptyHeader,
  EmptyMedia, EmptyTitle, GlideHighlight, Item, ItemContent, ItemDescription, ItemGroup, ItemMedia,
  ItemTitle, kindColorsOf, MatchText, SearchInput, Select, SelectContent, SelectItem, SelectTrigger,
  SelectValue, Skeleton, Status, toast, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

type Kind = keyof typeof KINDS;
// prettier-ignore
type Expense = { id: string; name: string; kind: Kind; day: string; amount: number; paid?: boolean };

// prettier-ignore
const KINDS = { travel: TrainIcon, office: PaperclipIcon, software: AppWindowIcon, meals: UtensilsIcon };
/** Each kind has one color, here and wherever else it is shown. */
const colors = kindColorsOf(Object.keys(KINDS));

const en = {
  search: "Search expenses",
  kind: "Kind",
  // prettier-ignore
  kinds: { all: "All kinds", travel: "Travel", office: "Office", software: "Software", meals: "Meals" },
  all: "Select all",
  count: (count: number) => (count === 1 ? "1 expense" : `${count} expenses`),
  of: (count: number, all: number) => `${count} of ${all} expenses`,
  selected: (count: number) => `${count} selected`,
  pay: "Mark as paid",
  paid: "Paid",
  remove: "Delete",
  removeAsk: (count: number) => (count === 1 ? "Delete 1 expense?" : `Delete ${count} expenses?`),
  forGood: "This can’t be undone.",
  empty: "No expenses yet",
  noMatch: "No expense matches",
  showAll: "Show all",
  loadFailed: "The expenses couldn’t be loaded",
  again: "Try again",
  notDone: "Nothing was changed. Try again.",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    search: "搜索支出",
    kind: "类别",
    kinds: { all: "全部类别", travel: "差旅", office: "办公", software: "软件", meals: "餐饮" },
    all: "全选",
    count: (count) => `${count} 笔支出`,
    of: (count, all) => `${all} 笔支出中的 ${count} 笔`,
    selected: (count) => `已选 ${count} 笔`,
    pay: "标为已付",
    paid: "已付",
    remove: "删除",
    removeAsk: (count) => `删除 ${count} 笔支出？`,
    forGood: "删除后无法恢复。",
    empty: "还没有支出",
    noMatch: "没有符合条件的支出",
    showAll: "显示全部",
    loadFailed: "支出加载失败",
    again: "重试",
    notDone: "没有任何改动，请重试。",
  },
};

type Props = {
  /** `null` while they load. */
  expenses: Expense[] | null;
  failed?: boolean;
  again: () => void;
  /** Each changes the rows, and throws when that fails. */
  pay: (ids: string[]) => Promise<unknown>;
  remove: (ids: string[]) => Promise<unknown>;
};

export function ExpenseList({ expenses, failed, again, pay, remove }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [ticked, setTicked] = useState<string[]>([]);
  const [asks, setAsks] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = useRef<HTMLElement>(null);
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "USD",
    currencyDisplay: "narrowSymbol",
  });
  const day = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" });

  if (!expenses)
    return failed ? (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    ) : (
      <div
        aria-busy="true"
        className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        {[1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-10 w-full" />
        ))}
      </div>
    );
  if (expenses.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon" color="blue">
            <ReceiptIcon />
          </EmptyMedia>
          <EmptyTitle>{t.empty}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  const words = query.trim().toLowerCase();
  const shown = expenses.filter(
    (one) => (kind === "all" || one.kind === kind) && one.name.toLowerCase().includes(words),
  );
  // Only what is in sight is acted on, never a ticked row that the search has hidden.
  const chosen = shown.filter((one) => ticked.includes(one.id)).map((one) => one.id);
  const kinds = Object.entries(t.kinds).map(([value, label]) => ({ value, label }));

  async function act(change: Props["pay"]) {
    setBusy(true);
    try {
      await change(chosen);
      setTicked([]);
      // The button that was pressed is gone with the selection.
      all.current?.focus();
    } catch {
      toast.add({ title: t.notDone });
    }
    setBusy(false);
    setAsks(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <div className="min-w-48 flex-1 sm:max-w-72">
          <SearchInput placeholder={t.search} value={query} onValueChange={setQuery} />
        </div>
        <Select items={kinds} value={kind} onValueChange={(value) => setKind(value ?? "all")}>
          <SelectTrigger aria-label={t.kind}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {kinds.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* One line over the rows: how many there are, or what to do with the ticked ones. */}
      <div className="flex min-h-8 items-center gap-3 text-sm text-muted-foreground">
        <Checkbox
          ref={all}
          aria-label={t.all}
          disabled={shown.length === 0}
          checked={chosen.length > 0 && chosen.length === shown.length}
          indeterminate={chosen.length > 0 && chosen.length < shown.length}
          onCheckedChange={(on) => setTicked(on ? shown.map((one) => one.id) : [])}
        />
        <span role="status" className="flex-1">
          {chosen.length > 0
            ? t.selected(chosen.length)
            : shown.length < expenses.length
              ? t.of(shown.length, expenses.length)
              : t.count(expenses.length)}
        </span>
        {chosen.length > 0 ? (
          <>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void act(pay)}>
              {t.pay}
            </Button>
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => setAsks(true)}>
              {t.remove}
            </Button>
          </>
        ) : (
          <span className="font-medium text-foreground tabular-nums">
            {money.format(shown.reduce((sum, one) => sum + one.amount, 0))}
          </span>
        )}
      </div>

      {shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.noMatch}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => (setQuery(""), setKind("all"))}>
              {t.showAll}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <GlideHighlight render={<ItemGroup flush className="gap-1" />}>
          {shown.map((one) => {
            const Icon = KINDS[one.kind];
            return (
              <Item key={one.id} size="sm" selected={chosen.includes(one.id)} render={<label />}>
                <Checkbox
                  checked={chosen.includes(one.id)}
                  onCheckedChange={(on) =>
                    setTicked(on ? [...ticked, one.id] : ticked.filter((id) => id !== one.id))
                  }
                />
                <ItemMedia variant="icon" color={colors.get(one.kind)}>
                  <Icon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>
                    <span className="truncate" title={one.name}>
                      <MatchText match={words}>{one.name}</MatchText>
                    </span>
                  </ItemTitle>
                  <ItemDescription>
                    {t.kinds[one.kind]} · {day.format(new Date(`${one.day}T00:00`))}
                  </ItemDescription>
                </ItemContent>
                <ItemContent className="flex-none items-end">
                  <span className="tabular-nums">{money.format(one.amount)}</span>
                  {one.paid ? <Status status="success">{t.paid}</Status> : null}
                </ItemContent>
              </Item>
            );
          })}
        </GlideHighlight>
      )}

      <ConfirmDialog
        open={asks}
        title={t.removeAsk(chosen.length)}
        description={t.forGood}
        confirmLabel={t.remove}
        variant="destructive"
        busy={busy}
        onClose={() => setAsks(false)}
        onConfirm={() => void act(remove)}
      />
    </div>
  );
}

// Example data. Your page passes its own rows, and asks its handler.
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  // prettier-ignore
  const [rows, setRows] = useState<Expense[]>([
    { id: "1", name: zh ? "去客户那里的火车票" : "Train to the client", kind: "travel", day: "2026-03-18", amount: 84.5 },
    { id: "2", name: zh ? "打印纸和硒鼓" : "Paper and toner", kind: "office", day: "2026-03-16", amount: 129, paid: true },
    { id: "3", name: zh ? "设计软件，全年" : "Design software, one year", kind: "software", day: "2026-03-11", amount: 1188 },
    { id: "4", name: zh ? "项目启动会午餐" : "Lunch at the kickoff", kind: "meals", day: "2026-03-09", amount: 212.4, paid: true },
    { id: "5", name: zh ? "展会两晚住宿" : "Two nights at the fair", kind: "travel", day: "2026-03-02", amount: 318 },
  ]);
  return (
    <ExpenseList
      expenses={rows}
      again={() => {}}
      pay={async (ids) =>
        setRows(rows.map((one) => (ids.includes(one.id) ? { ...one, paid: true } : one)))
      }
      remove={async (ids) => setRows(rows.filter((one) => !ids.includes(one.id)))}
      {...props}
    />
  );
}
