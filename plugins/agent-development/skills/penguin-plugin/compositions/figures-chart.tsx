// What the figures say, in one large sentence, with the chart they come from and the share of each kind.
// Take it where people ask "how is it going, and what is it made of?": use, visits, hours, costs.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Reading`, the kinds, the sentence and TEXT; delete `Example`.
// Which chart fits: reference/any-page.md. A long wait or a failure: kit/flows/loading.md.
import { useState } from "react";
import { ChartColumnIcon, CircleAlertIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, ChartContainer, ChartLegend, ChartLegendContent,
  ChartTooltip, ChartTooltipContent, Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle,
  kindColorsOf, kindPaint, Progress, Section, SectionAction, SectionContent, SectionHeader,
  SectionTitle, Segmented, SegmentedItem, Skeleton, useKitLocale, type ChartConfig, type KitLocale,
} from "@prismshadow/penguin-kit";

type Kind = "kitchen" | "bath" | "garden";
/** `day` is YYYY-MM-DD, `amount` in litres. */
type Reading = { day: string; kind: Kind; amount: number };

const en = {
  kinds: { kitchen: "Kitchen", bath: "Bathroom", garden: "Garden" } satisfies Record<Kind, string>,
  period: "Period",
  weeks: (count: number) => `${count} weeks`,
  most: "Uses the most water",
  sum: (sum: string) => `${sum} in all`,
  more: (share: string) => `${share} more than the period before`,
  less: (share: string) => `${share} less than the period before`,
  same: "as in the period before",
  chart: "Water per week",
  week: (day: string) => `Week from ${day}`,
  empty: "No readings yet",
  emptyHint: "The first one you enter shows here.",
  loadFailed: "The readings couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    kinds: { kitchen: "厨房", bath: "浴室", garden: "花园" },
    period: "时间范围",
    weeks: (count) => `${count} 周`,
    most: "用水最多的是",
    sum: (sum) => `一共 ${sum}`,
    more: (share) => `比上一期多 ${share}`,
    less: (share) => `比上一期少 ${share}`,
    same: "和上一期持平",
    chart: "每周用水",
    week: (day) => `${day}起的一周`,
    empty: "还没有读数",
    emptyHint: "填上第一次读数后，会显示在这里。",
    loadFailed: "读数加载失败",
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
const total = (readings: Reading[]) => readings.reduce((sum, one) => sum + one.amount, 0);

type Props = {
  /** `null` while they load. For the comparison they reach back twice as far as is shown. */
  readings: Reading[] | null;
  failed?: boolean;
  again: () => void;
};

export function WaterFigures({ readings, failed, again }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [period, setPeriod] = useState("6");
  const number = (value: number, options?: Intl.NumberFormatOptions) =>
    new Intl.NumberFormat(locale, options).format(value);
  const litres = (value: number) => number(value, { style: "unit", unit: "liter" });
  const dayName = (day: Date) => day.toLocaleDateString(locale, { month: "short", day: "numeric" });

  if (!readings)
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
  if (readings.length === 0)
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
  /** The readings of the weeks from `from` to `to`, counted back from today. */
  const between = (from: number, to: number) =>
    readings.filter(({ day }) => daysAgo(day) >= from * 7 && daysAgo(day) < to * 7);
  const now = between(0, weeks);
  const before = between(weeks, 2 * weeks);
  const change = total(before) > 0 ? total(now) / total(before) - 1 : null;
  const share = (part: number) => number(part, { style: "percent" });
  const against =
    change === null
      ? null
      : Math.abs(change) < 0.005
        ? t.same
        : change > 0
          ? t.more(share(change))
          : t.less(share(-change));

  // A kind keeps its color when another period lacks one of them.
  const kinds = Object.keys(t.kinds) as Kind[];
  const colors = kindColorsOf(kinds);
  const config: ChartConfig = Object.fromEntries(
    kinds.map((kind) => [kind, { label: t.kinds[kind], color: kindPaint(colors.get(kind)!) }]),
  );
  /** The largest first. */
  const parts = kinds
    .map((kind) => ({ kind, amount: total(now.filter((one) => one.kind === kind)) }))
    .sort((a, b) => b.amount - a.amount);
  const rows = Array.from({ length: weeks }, (_, i) => {
    const back = weeks - 1 - i;
    const week = between(back, back + 1);
    const sums = kinds.map((kind) => [kind, total(week.filter((one) => one.kind === kind))]);
    return { week: dayName(dayBefore(back * 7 + 6)), ...Object.fromEntries(sums) };
  });

  return (
    <div className="grid gap-x-12 gap-y-8 md:grid-cols-[17rem_1fr]">
      <div className="flex flex-col gap-6">
        <div>
          <h2 className="text-base text-muted-foreground">{t.most}</h2>
          <p className="font-serif text-4xl leading-tight font-semibold sm:text-5xl sm:leading-tight">
            {t.kinds[parts[0]!.kind]}
          </p>
          <p className="text-base">
            {t.sum(litres(total(now)))}
            {against ? ` · ${against}` : ""}
          </p>
        </div>
        <ul className="flex flex-col gap-4">
          {parts.map(({ kind, amount }) => (
            <li key={kind} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-base font-medium">{t.kinds[kind]}</span>
                <span className="tabular-nums">
                  {litres(amount)}{" "}
                  <span className="text-muted-foreground">
                    {share(amount / Math.max(total(now), 1))}
                  </span>
                </span>
              </div>
              <Progress
                value={(100 * amount) / Math.max(total(now), 1)}
                color={colors.get(kind)}
                aria-label={t.kinds[kind]}
              />
            </li>
          ))}
        </ul>
      </div>
      <Section>
        <SectionHeader>
          <SectionTitle>{t.chart}</SectionTitle>
          <SectionAction>
            <Segmented value={period} onValueChange={setPeriod} aria-label={t.period}>
              <SegmentedItem value="6">{t.weeks(6)}</SegmentedItem>
              <SegmentedItem value="12">{t.weeks(12)}</SegmentedItem>
            </Segmented>
          </SectionAction>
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
                    valueFormatter={(value) => litres(Number(value))}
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
const READINGS: Reading[] = Array.from({ length: 168 }, (_, i) => ({
  day: dayBefore(i).toLocaleDateString("sv"),
  kind: (["bath", "kitchen", "bath", "garden"] as const)[i % 4]!,
  amount: 60 + ((i * 37) % 90) + Math.round((168 - i) / 4),
}));
export function Example(props: Partial<Props>) {
  return <WaterFigures readings={READINGS} again={() => {}} {...props} />;
}
