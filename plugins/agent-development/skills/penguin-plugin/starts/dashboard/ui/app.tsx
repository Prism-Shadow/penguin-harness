// Figures at a glance: totals, how they moved, and what they are made of.
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ChartColumnIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  AppTitleRow,
  Button,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  PageFrame,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
  Stat,
  StatDescription,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useKitLocale,
  type ChartConfig,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Sale = { day: string; product: string; amount: number };

const en = {
  sales: "Sales",
  period: "Period",
  days: (count: number) => `${count} days`,
  range: (from: string, to: string) => `${from} to ${to}`,
  more: (share: string, count: number) => `${share} more than the ${count} days before`,
  less: (share: string, count: number) => `${share} less than the ${count} days before`,
  same: (count: number) => `As much as the ${count} days before`,
  nothingBefore: (count: number) => `Nothing in the ${count} days before`,
  orders: (count: number) => (count === 1 ? "1 order" : `${count} orders`),
  average: (sum: string) => `${sum} each on average`,
  best: (name: string) => `${name} sold best`,
  perDay: "Sales per day",
  perProduct: "Sales per product",
  product: "Product",
  share: "Share",
  nothingNow: (from: string, to: string) => `No sales from ${from} to ${to}`,
  lastOne: (day: string) => `The last one was on ${day}.`,
  empty: "No sales yet",
  emptyHint: "They show here as soon as the first one is recorded.",
  loadFailed: "The sales couldn't be loaded",
  again: "Try again",
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    sales: "销售额",
    period: "时间范围",
    days: (count) => `${count} 天`,
    range: (from, to) => `${from}至${to}`,
    more: (share, count) => `比之前 ${count} 天多 ${share}`,
    less: (share, count) => `比之前 ${count} 天少 ${share}`,
    same: (count) => `和之前 ${count} 天持平`,
    nothingBefore: (count) => `之前 ${count} 天没有销售`,
    orders: (count) => `${count} 个订单`,
    average: (sum) => `平均每单 ${sum}`,
    best: (name) => `${name}卖得最好`,
    perDay: "每日销售额",
    perProduct: "各商品销售额",
    product: "商品",
    share: "占比",
    nothingNow: (from, to) => `${from}至${to}没有销售`,
    lastOne: (day) => `最近一次是 ${day}。`,
    empty: "还没有销售",
    emptyHint: "记录第一笔销售后，这里会显示数据。",
    loadFailed: "销售数据加载失败",
    again: "重试",
  },
};

/** The page's words and figures, in the language chosen in the app. */
function useText() {
  const locale = useKitLocale();
  const number = (options: Intl.NumberFormatOptions) => {
    const format = new Intl.NumberFormat(locale, options);
    return (value: number) => format.format(value);
  };
  return {
    t: TEXT[locale],
    money: number({ style: "currency", currency: "USD", currencyDisplay: "narrowSymbol" }),
    percent: number({ style: "percent" }),
    short: number({ notation: "compact" }),
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" }),
  };
}

const total = (sales: Sale[]) => sales.reduce((sum, sale) => sum + sale.amount, 0);
/** The last `count` days as YYYY-MM-DD, the oldest first, `back` days ago. */
const lastDays = (count: number, back = 0) =>
  Array.from({ length: count }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - back - (count - 1 - i));
    return day.toLocaleDateString("sv");
  });
/** Adds up the sales that share a key, the largest first. */
function sums(sales: Sale[], key: (sale: Sale) => string) {
  const by = new Map<string, number>();
  for (const sale of sales) by.set(key(sale), (by.get(key(sale)) ?? 0) + sale.amount);
  return [...by].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
}

function App() {
  const { t, money, percent, short, day: dayName } = useText();
  const [sales, setSales] = useState<Sale[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState("7");

  const load = () =>
    fetch("../api/sales")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
      .then(
        (said: { sales: Sale[] }) => (setSales(said.sales), setFailed(false)),
        () => setFailed(true),
      );
  useEffect(() => void load(), []);

  if (failed)
    return (
      <Page title={t.sales}>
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
  if (sales === null) return <Waiting />;
  if (sales.length === 0)
    return (
      <Page title={t.sales}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ChartColumnIcon />
            </EmptyMedia>
            <EmptyTitle>{t.empty}</EmptyTitle>
            <EmptyDescription>{t.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </Page>
    );

  const count = Number(period);
  const days = lastDays(count);
  const before = new Set(lastDays(count, count));
  const now = sales.filter((sale) => days.includes(sale.day));
  const earlier = total(sales.filter((sale) => before.has(sale.day)));
  const change = earlier ? total(now) / earlier - 1 : null;
  const daily = days.map((day) => ({
    day,
    amount: total(now.filter((sale) => sale.day === day)),
  }));
  const products = sums(now, (sale) => sale.product);
  const best = products[0];
  const chart = {
    amount: { label: t.sales, color: "var(--chart-1)" },
  } satisfies ChartConfig;

  const choice = (
    <Segmented value={period} onValueChange={setPeriod} aria-label={t.period}>
      <SegmentedItem value="7">{t.days(7)}</SegmentedItem>
      <SegmentedItem value="30">{t.days(30)}</SegmentedItem>
    </Segmented>
  );
  return (
    <Page title={t.sales}>
      <PageFrame>
        {now.length === 0 ? (
          <>
            {choice}
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t.nothingNow(dayName(days[0]!), dayName(days.at(-1)!))}</EmptyTitle>
                <EmptyDescription>
                  {t.lastOne(
                    dayName(
                      sales
                        .map((sale) => sale.day)
                        .sort()
                        .at(-1)!,
                    ),
                  )}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          </>
        ) : (
          <div className="flex flex-col gap-8">
            {/* The one figure the page is opened for, in words against before; the rest is a quiet line. */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <Stat>
                <StatLabel>{t.range(dayName(days[0]!), dayName(days.at(-1)!))}</StatLabel>
                <StatValue>{money(total(now))}</StatValue>
                <StatDescription className="text-foreground">
                  {change === null
                    ? t.nothingBefore(count)
                    : Math.round(change * 100) === 0
                      ? t.same(count)
                      : (change < 0 ? t.less : t.more)(percent(Math.abs(change)), count)}
                </StatDescription>
                <StatDescription className="flex flex-wrap gap-x-4 gap-y-1">
                  <span>{t.orders(now.length)}</span>
                  <span>{t.average(money(total(now) / now.length))}</span>
                  {best ? <span>{t.best(best.name)}</span> : null}
                </StatDescription>
              </Stat>
              {choice}
            </div>

            <Section>
              <SectionHeader>
                <SectionTitle>{t.perDay}</SectionTitle>
              </SectionHeader>
              <SectionContent>
                <ChartContainer config={chart} className="aspect-auto h-64 w-full">
                  <BarChart data={daily}>
                    <CartesianGrid vertical={false} />
                    <XAxis
                      dataKey="day"
                      tickFormatter={dayName}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tickFormatter={(amount) => short(Number(amount))}
                      tickLine={false}
                      axisLine={false}
                      width={40}
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          labelFormatter={(day) => dayName(String(day))}
                          valueFormatter={(amount) => money(Number(amount))}
                        />
                      }
                    />
                    <Bar
                      dataKey="amount"
                      fill="var(--color-amount)"
                      radius={4}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ChartContainer>
              </SectionContent>
            </Section>

            <Section>
              <SectionHeader>
                <SectionTitle>{t.perProduct}</SectionTitle>
              </SectionHeader>
              <SectionContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.product}</TableHead>
                      <TableHead className="text-right">{t.sales}</TableHead>
                      <TableHead className="text-right">{t.share}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {products.map((product) => (
                      <TableRow key={product.name}>
                        <TableCell>{product.name}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {money(product.amount)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {percent(product.amount / total(now))}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </SectionContent>
            </Section>
          </div>
        )}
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
    <Page title={t.sales}>
      <PageFrame>
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          <Skeleton className="h-16 w-64" />
          <Skeleton className="h-64 w-full" />
        </div>
      </PageFrame>
    </Page>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
