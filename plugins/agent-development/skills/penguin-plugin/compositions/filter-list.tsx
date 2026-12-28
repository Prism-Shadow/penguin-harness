// A list that opens on what waits, with counted choices, a search, and actions on one row or several.
// Take it for things people look up, act on one by one, or tidy up by the dozen: loans, repairs, contacts.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Loan`, VIEWS, the block in front of a row, the two actions and TEXT; delete `Example`.
// How it behaves: kit/flows/search-and-filter.md, kit/flows/destructive-actions.md.
import { useRef, useState } from "react";
import { CircleAlertIcon, HammerIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, Checkbox, ConfirmDialog, Empty, EmptyContent, EmptyHeader,
  EmptyMedia, EmptyTitle, Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle,
  MatchText, SearchInput, Skeleton, toast, ToggleGroup, ToggleGroupItem, useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";

/** Days are YYYY-MM-DD. `back` is the day it came back. */
type Loan = { id: string; name: string; to: string; since: string; due: string; back?: string };

const today = () => new Date().toLocaleDateString("sv");
/** The first one is what the page opens on. */
const VIEWS = {
  out: (loan: Loan) => !loan.back,
  late: (loan: Loan) => !loan.back && loan.due < today(),
  back: (loan: Loan) => !!loan.back,
};
type View = keyof typeof VIEWS;

const en = {
  views: { out: "Lent out", late: "Overdue", back: "Back" },
  view: "Which tools",
  search: "Search by tool or person",
  all: "Select all",
  count: (count: number) => (count === 1 ? "1 tool" : `${count} tools`),
  selected: (count: number) => `${count} selected`,
  days: "days",
  since: (to: string, day: string) => `${to}, since ${day}`,
  due: (day: string) => `due ${day}`,
  late: (count: number) => (count === 1 ? "1 day overdue" : `${count} days overdue`),
  wasBack: (day: string) => `back on ${day}`,
  take: "It’s back",
  remove: "Delete",
  removeAsk: (count: number) => (count === 1 ? "Delete 1 loan?" : `Delete ${count} loans?`),
  forGood: "This can’t be undone.",
  empty: "Nothing lent out yet",
  noMatch: "Nothing here",
  showAll: "Show what is lent out",
  loadFailed: "The loans couldn’t be loaded",
  again: "Try again",
  notDone: "Nothing was changed. Try again.",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    views: { out: "借出中", late: "已超期", back: "已归还" },
    view: "看哪些工具",
    search: "搜工具或借的人",
    all: "全选",
    count: (count) => `${count} 件工具`,
    selected: (count) => `已选 ${count} 件`,
    days: "天",
    since: (to, day) => `${to}，${day}借走`,
    due: (day) => `${day}该还`,
    late: (count) => `超期 ${count} 天`,
    wasBack: (day) => `${day}已还`,
    take: "已还",
    remove: "删除",
    removeAsk: (count) => `删除 ${count} 条借用记录？`,
    forGood: "删除后无法恢复。",
    empty: "还没有借出过工具",
    noMatch: "这里没有工具",
    showAll: "看借出中的",
    loadFailed: "借用记录加载失败",
    again: "重试",
    notDone: "没有任何改动，请重试。",
  },
};

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00Z`) - Date.parse(`${from}T00:00Z`)) / 86_400_000);

type Props = {
  /** `null` while they load. */
  loans: Loan[] | null;
  failed?: boolean;
  again: () => void;
  /** Each changes the rows, and throws when that fails. */
  take: (ids: string[]) => Promise<unknown>;
  remove: (ids: string[]) => Promise<unknown>;
};

export function LoanList({ loans, failed, again, take, remove }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [query, setQuery] = useState("");
  const [view, setView] = useState<View>("out");
  const [ticked, setTicked] = useState<string[]>([]);
  const [asks, setAsks] = useState(false);
  const [busy, setBusy] = useState(false);
  const all = useRef<HTMLElement>(null);
  const dayName = (day: string) =>
    new Date(`${day}T00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" });

  if (!loans)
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
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    );
  if (loans.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <HammerIcon />
          </EmptyMedia>
          <EmptyTitle>{t.empty}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  const words = query.trim().toLowerCase();
  const found = loans.filter((loan) => `${loan.name} ${loan.to}`.toLowerCase().includes(words));
  const shown = found.filter(VIEWS[view]);
  // Only what is in sight is acted on, never a ticked row that the search has hidden.
  const chosen = shown.filter((loan) => ticked.includes(loan.id)).map((loan) => loan.id);

  async function act(change: Props["take"], ids: string[]) {
    setBusy(true);
    try {
      await change(ids);
      setTicked(ticked.filter((id) => !ids.includes(id)));
      // The button that was pressed is gone with its row.
      all.current?.focus();
    } catch {
      toast.add({ title: t.notDone });
    }
    setBusy(false);
    setAsks(false);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          aria-label={t.view}
          value={[view]}
          onValueChange={([next]) => next && setView(next as View)}
        >
          {(Object.keys(VIEWS) as View[]).map((id) => (
            <ToggleGroupItem key={id} value={id}>
              {t.views[id]}
              <span className="font-normal tabular-nums opacity-70">
                {found.filter(VIEWS[id]).length}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="w-full sm:w-64">
          <SearchInput placeholder={t.search} value={query} onValueChange={setQuery} />
        </div>
      </div>

      {/* One line over the rows: how many there are, or what to do with the ticked ones. */}
      <div className="flex min-h-8 items-center gap-3 text-sm text-muted-foreground">
        <Checkbox
          ref={all}
          aria-label={t.all}
          disabled={shown.length === 0}
          checked={chosen.length > 0 && chosen.length === shown.length}
          indeterminate={chosen.length > 0 && chosen.length < shown.length}
          onCheckedChange={(on) => setTicked(on ? shown.map((loan) => loan.id) : [])}
        />
        <span role="status" className="flex-1">
          {chosen.length > 0 ? t.selected(chosen.length) : t.count(shown.length)}
        </span>
        {chosen.length > 0 ? (
          <>
            {view === "back" ? null : (
              <Button size="sm" disabled={busy} onClick={() => void act(take, chosen)}>
                {t.take}
              </Button>
            )}
            <Button variant="destructive" size="sm" disabled={busy} onClick={() => setAsks(true)}>
              {t.remove}
            </Button>
          </>
        ) : null}
      </div>

      {shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.noMatch}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => (setQuery(""), setView("out"))}>
              {t.showAll}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ItemGroup flush className="gap-1">
          {shown.map((loan) => {
            const late = VIEWS.late(loan);
            return (
              <Item key={loan.id} size="sm" selected={chosen.includes(loan.id)}>
                <Checkbox
                  aria-label={loan.name}
                  checked={chosen.includes(loan.id)}
                  onCheckedChange={(on) =>
                    setTicked(on ? [...ticked, loan.id] : ticked.filter((id) => id !== loan.id))
                  }
                />
                {/* What people look for first, as a block: how many days it is away. */}
                <span
                  className={`flex size-14 shrink-0 flex-col items-center justify-center rounded-xl ${late ? "bg-warning/15 text-warning-ink" : "bg-surface"}`}
                >
                  <span className="text-xl leading-none font-semibold tabular-nums">
                    {daysBetween(loan.since, loan.back ?? today())}
                  </span>
                  <span className="text-xs">{t.days}</span>
                </span>
                <ItemContent>
                  <ItemTitle lines={2} className="text-base">
                    <MatchText match={words}>{loan.name}</MatchText>
                  </ItemTitle>
                  <ItemDescription>
                    {t.since(loan.to, dayName(loan.since))} ·{" "}
                    {loan.back
                      ? t.wasBack(dayName(loan.back))
                      : late
                        ? t.late(daysBetween(loan.due, today()))
                        : t.due(dayName(loan.due))}
                  </ItemDescription>
                </ItemContent>
                {loan.back ? null : (
                  <ItemActions>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void act(take, [loan.id])}
                    >
                      {t.take}
                    </Button>
                  </ItemActions>
                )}
              </Item>
            );
          })}
        </ItemGroup>
      )}

      <ConfirmDialog
        open={asks}
        title={t.removeAsk(chosen.length)}
        description={t.forGood}
        confirmLabel={t.remove}
        variant="destructive"
        busy={busy}
        onClose={() => setAsks(false)}
        onConfirm={() => void act(remove, chosen)}
      />
    </div>
  );
}

// Example data. Your page passes its own rows, and asks its handler.
const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toLocaleDateString("sv");
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  const [first, second] = zh
    ? ["示例邻居", "示例同事"]
    : ["Example neighbour", "Example colleague"];
  // prettier-ignore
  const [rows, setRows] = useState<Loan[]>([
    { id: "1", name: zh ? "冲击钻，带一盒钻头" : "Hammer drill with a box of bits", to: first!, since: ago(31), due: ago(10) },
    { id: "2", name: zh ? "三米人字梯" : "Three-metre stepladder", to: second!, since: ago(6), due: ago(-8) },
    { id: "3", name: zh ? "激光水平仪" : "Laser level", to: second!, since: ago(2), due: ago(-5) },
    { id: "4", name: zh ? "高压清洗机" : "Pressure washer", to: first!, since: ago(40), due: ago(33), back: ago(34) },
  ]);
  return (
    <LoanList
      loans={rows}
      again={() => {}}
      take={async (ids) =>
        setRows((now) => now.map((one) => (ids.includes(one.id) ? { ...one, back: today() } : one)))
      }
      remove={async (ids) => setRows((now) => now.filter((one) => !ids.includes(one.id)))}
      {...props}
    />
  );
}
