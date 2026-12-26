// A row of figures and the chart they come from: sales, visits, hours, costs, by kind and by week.
// Take it where people ask "how is it going, and what is it made of?".
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Sale`, the kinds, the three figures and TEXT; delete `Example`.
// Which chart fits: reference/any-page.md. A long wait or a failure: kit/flows/loading.md.
import { useState } from "react";
import { ChartColumnIcon, CircleAlertIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, ChartContainer, ChartLegend, ChartLegendContent,
  ChartTooltip, ChartTooltipContent, Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle,
  kindColorsOf, kindPaint, Section, SectionContent, SectionHeader, SectionTitle, Segmented, SegmentedItem, Skeleton, Stat, StatDescription, StatGroup,
  StatLabel, StatValue, useKitLocale, type ChartConfig, type KitLocale,
} from "@prismshadow/penguin-kit";

type Kind = "shop" | "market" | "online";
/** `day` is YYYY-MM-DD. */
type Sale = { day: string; kind: Kind; amount: number };

const en = {
  kinds: { shop: "Shop", market: "Market stall", online: "Online" } satisfies Record<Kind, string>,
  period: "Period",
  weeks: (count: number) => `${count} weeks`,
  sales: "Sales",
  orders: "Orders",
  average: "Average order",
  more: (share: string) => `${share} more than the period before`,
  less: (share: string) => `${share} less than the period before`,
  same: "As in the period before",
  none: "Nothing in the period before",
  chart: "Sales per week",
  week: (day: string) => `Week from ${day}`,
  empty: "No sales yet",
  emptyHint: "The first one you record shows here.",
  loadFailed: "The sales couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    kinds: { shop: "门店", market: "市集", online: "网店" },
    period: "时间范围",
    weeks: (count) => `${count} 周`,
    sales: "销售额",
    orders: "订单",
    average: "平均每单",
    more: (share) => `比上一期多 ${share}`,
    less: (share) => `比上一期少 ${share}`,
    same: "和上一期持平",
    none: "上一期没有销售",
    chart: "每周销售额",
    week: (day) => `${day}起的一周`,
    empty: "还没有销售",
    emptyHint: "记录第一笔销售后，会显示在这里。",
    loadFailed: "销售数据加载失败",
    again: "重试",
  },
};

const today = () => new Date(new Date().setHours(0, 0, 0, 0));
const daysAgo = (day: string) =>
  Math.round((today().getTime() - new Date(`${day}T00:00`).getTime()) / 86_400_000);
/** The day `count` days ago. */
const dayBefore = (count: number) => {
  const day = today();
  day.setDate(day.getDate() - count);
  return day;
};
const total = (sales: Sale[]) => sales.reduce((sum, sale) => sum + sale.amount, 0);

type Props = {
  /** `null` while they load. For the comparison they reach back twice as far as is shown. */
  sales: Sale[] | null;
  failed?: boolean;
  again: () => void;
};

export function SalesFigures({ sales, failed, again }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [period, setPeriod] = useState("6");
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(locale, options).format(value);
  const money = (value: number, digits = 0) =>
    number(value, {
      style: "currency",
      currency: "USD",
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: digits,
    });
  const dayName = (day: Date) => day.toLocaleDateString(locale, { month: "short", day: "numeric" });

  if (!sales)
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
        className="flex animate-in flex-col gap-8 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  if (sales.length === 0)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon" color="blue">
            <ChartColumnIcon />
          </EmptyMedia>
          <EmptyTitle>{t.empty}</EmptyTitle>
          <EmptyDescription>{t.emptyHint}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  const weeks = Number(period);
  /** The sales of the weeks from `from` to `to`, counted back from today. */
  const between = (from: number, to: number) =>
    sales.filter(({ day }) => daysAgo(day) >= from * 7 && daysAgo(day) < to * 7);
  const now = between(0, weeks);
  const before = between(weeks, 2 * weeks);
  const average = (some: Sale[]) => (some.length > 0 ? total(some) / some.length : 0);
  const figures = [
    { label: t.sales, value: money(total(now)), now: total(now), before: total(before) },
    { label: t.orders, value: number(now.length), now: now.length, before: before.length },
    { label: t.average, value: money(average(now), 2), now: average(now), before: average(before) },
  ];
  const against = (figure: { now: number; before: number }) => {
    if (figure.before === 0) return t.none;
    const change = figure.now / figure.before - 1;
    const share = number(Math.abs(change), { style: "percent" });
    return Math.abs(change) < 0.005 ? t.same : change > 0 ? t.more(share) : t.less(share);
  };

  // A kind keeps its color when another period lacks one of them.
  const kinds = Object.keys(t.kinds) as Kind[];
  const colors = kindColorsOf(kinds);
  const config: ChartConfig = Object.fromEntries(
    kinds.map((kind) => [kind, { label: t.kinds[kind], color: kindPaint(colors.get(kind)!) }]),
  );
  const rows = Array.from({ length: weeks }, (_, i) => {
    const back = weeks - 1 - i;
    const sold = between(back, back + 1);
    const sums = kinds.map((kind) => [kind, total(sold.filter((sale) => sale.kind === kind))]);
    return { week: dayName(dayBefore(back * 7 + 6)), ...Object.fromEntries(sums) };
  });

  return (
    <div className="flex flex-col gap-8">
      <Segmented value={period} onValueChange={setPeriod} aria-label={t.period}>
        <SegmentedItem value="6">{t.weeks(6)}</SegmentedItem>
        <SegmentedItem value="12">{t.weeks(12)}</SegmentedItem>
      </Segmented>
      <StatGroup columns={3} className="[--stat-min:6rem]">
        {figures.map((figure) => (
          <Stat key={figure.label}>
            <StatLabel>{figure.label}</StatLabel>
            <StatValue>{figure.value}</StatValue>
            <StatDescription>{against(figure)}</StatDescription>
          </Stat>
        ))}
      </StatGroup>
      <Section>
        <SectionHeader>
          <SectionTitle>{t.chart}</SectionTitle>
        </SectionHeader>
        <SectionContent>
          <ChartContainer config={config} className="aspect-auto h-72 w-full">
            <BarChart data={rows}>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="week" tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis
                tickFormatter={(value) => number(Number(value), { notation: "compact" })}
                tickLine={false}
                axisLine={false}
                width="auto"
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    labelFormatter={(week) => t.week(String(week))}
                    valueFormatter={(value) => money(Number(value))}
                  />
                }
              />
              {kinds.map((kind) => (
                <Bar
                  key={kind}
                  dataKey={kind}
                  stackId="week"
                  fill={`var(--color-${kind})`}
                  isAnimationActive={false}
                />
              ))}
              <ChartLegend content={<ChartLegendContent />} />
            </BarChart>
          </ChartContainer>
        </SectionContent>
      </Section>
    </div>
  );
}

// Example data, made by a formula. Your page passes what its handler has.
const SALES: Sale[] = Array.from({ length: 168 }, (_, i) => ({
  day: dayBefore(i).toLocaleDateString("sv"),
  kind: (["online", "shop", "online", "market"] as const)[i % 4]!,
  amount: 60 + ((i * 37) % 90) + Math.round((168 - i) / 4),
}));
export function Example(props: Partial<Props>) {
  return <SalesFigures sales={SALES} again={() => {}} {...props} />;
}
