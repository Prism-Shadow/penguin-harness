// What the electricity meter says: the month against the last one, day by day, what draws it, and the day's reading to enter.
import { memo, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowDownRightIcon, ArrowUpRightIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, XAxis, YAxis } from "recharts";
import {
  AppTitleRow,
  Button,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  NumberInput,
  PageFrame,
  Progress,
  Segmented,
  SegmentedItem,
  useKitLocale,
  type KindColor,
  type KitLocale,
} from "@prismshadow/penguin-kit";

const en = {
  name: "Meter",
  month: "December so far",
  less: (p: number) => `${p}% less than in November`,
  cost: "costs",
  left: "at this pace",
  by: "Day by day",
  days: { "14": "2 weeks", "28": "4 weeks" },
  mean: "average",
  what: "What draws it",
  read: "Today’s reading",
  was: (n: string) => `Yesterday ${n}`,
  save: "Save",
  used: (n: number) => `${n} kWh since yesterday`,
  unit: "kWh",
  last: "Last readings",
  most: "most",
  sat: "Saturday, the oven was on",
  /** What a unit costs, in the reader's money. */
  price: (kWh: number) => `$${(kWh * 0.17).toFixed(2)}`,
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "电表",
    month: "12 月到今天",
    less: (p) => `比 11 月同期少 ${p}%`,
    cost: "电费",
    left: "照这样到月底",
    by: "每天用了多少",
    days: { "14": "两周", "28": "四周" },
    mean: "平均",
    what: "用在哪里",
    read: "今天的读数",
    was: (n) => `昨天 ${n}`,
    save: "记下",
    used: (n) => `比昨天多 ${n} 度`,
    unit: "度",
    last: "最近读数",
    most: "最多",
    sat: "周六，烤箱开了一下午",
    price: (kWh) => `¥${(kWh * 0.56).toFixed(2)}`,
  },
};

const USED = [
  6.1, 5.8, 7.4, 8.9, 6.2, 5.5, 5.9, 6.4, 6.0, 7.1, 9.6, 8.2, 5.7, 6.3, 6.6, 5.9, 7.7, 10.2, 7.9,
  6.1, 5.6, 6.8, 6.2, 7.3, 9.1, 12.4, 8.3, 0,
];
const DAYS = USED.map((used, i) => ({ day: new Date(2026, 11, i + 1), used }));
/** What draws it: its part of the month, and what it took in the same days of November. */
const DRAWS: { name: Record<KitLocale, string>; part: number; was: number; color: KindColor }[] = [
  { name: { en: "Heating", zh: "取暖" }, part: 0.42, was: 96, color: "orange" },
  { name: { en: "Hot water", zh: "热水" }, part: 0.23, was: 51, color: "blue" },
  { name: { en: "Kitchen", zh: "厨房" }, part: 0.19, was: 33, color: "teal" },
  { name: { en: "Everything else", zh: "其他" }, part: 0.16, was: 38, color: "violet" },
];

const YESTERDAY = 48210;
/** The day that is entered here: its use counts once the reading is saved. */
const TODAY = DAYS.at(-1)!.day;
const round = (n: number) => Math.round(n * 10) / 10;
/** A reading as the meter shows it, with its one decimal. */
const reading = (n: number, locale: string) =>
  n.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const long = (d: Date, locale: string) =>
  d.toLocaleDateString(locale, { month: "short", day: "numeric", weekday: "short" });

/** The chart alone: it isn't drawn again with every digit of the reading. */
const DayByDay = memo(function DayByDay({ days }: { days: typeof DAYS }) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [span, setSpan] = useState<"14" | "28">("28");
  const shown = days.slice(-Number(span));
  const mean = shown.reduce((sum, d) => sum + d.used, 0) / shown.filter((d) => d.used).length;
  const top = Math.max(...shown.map((d) => d.used));
  const day = (d: Date) => d.toLocaleDateString(locale, { month: "numeric", day: "numeric" });

  return (
    <div className="border-t p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-medium">{t.by}</h2>
        <Segmented
          size="sm"
          value={span}
          onValueChange={(v) => setSpan(v as typeof span)}
          aria-label={t.by}
        >
          <SegmentedItem value="14">{t.days[14]}</SegmentedItem>
          <SegmentedItem value="28">{t.days[28]}</SegmentedItem>
        </Segmented>
      </div>
      <ChartContainer
        config={{ used: { label: t.unit, color: "#e8a33d" } }}
        className="h-52 w-full"
      >
        <BarChart data={shown} margin={{ left: 0, right: 0, top: 8, bottom: 0 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="day"
            tickFormatter={day}
            tickLine={false}
            axisLine={false}
            minTickGap={28}
          />
          <YAxis width={28} tickLine={false} axisLine={false} tickCount={4} />
          <ChartTooltip
            content={
              <ChartTooltipContent labelFormatter={(_, p) => long(p[0]!.payload.day, locale)} />
            }
          />
          <Bar dataKey="used" radius={4} isAnimationActive={false}>
            {shown.map((d) => (
              <Cell key={+d.day} fill={d.used === top ? "#d9632b" : "#f0bd6a"} />
            ))}
          </Bar>
          <ReferenceLine y={mean} stroke="var(--foreground)" strokeDasharray="3 4" />
        </BarChart>
      </ChartContainer>
      <p className="mt-2 flex flex-wrap gap-x-5 text-sm text-muted-foreground">
        <span>
          - - {t.mean} {mean.toFixed(1)} {t.unit}
        </span>
        <span>
          <span className="font-medium text-[#b84a18] dark:text-[#f08a58]">
            {t.most} {top}
          </span>{" "}
          · {t.sat}
        </span>
      </p>
    </div>
  );
});

function App() {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [now, setNow] = useState<number | null>(48216.5);
  const [saved, setSaved] = useState(YESTERDAY);
  const days = useMemo(
    () => DAYS.map((d) => (d.day === TODAY ? { ...d, used: round(saved - YESTERDAY) } : d)),
    [saved],
  );
  const counted = days.filter((d) => d.used);
  const month = days.reduce((sum, d) => sum + d.used, 0);
  let total = saved;
  const last = counted
    .slice(-5)
    .reverse()
    .map((d) => {
      const at = total;
      total -= d.used;
      return { ...d, at };
    });

  return (
    <>
      <AppTitleRow title={t.name} status={long(TODAY, locale)} />
      <PageFrame>
        <div className="grid gap-5 sm:grid-cols-[1fr_16rem] lg:grid-cols-[1fr_18rem]">
          <Card flush className="gap-0">
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3 p-5">
              <div>
                <p className="text-sm text-muted-foreground">{t.month}</p>
                <p className="text-4xl font-semibold tabular-nums">
                  {Math.round(month)}
                  <span className="ms-1.5 text-lg font-normal text-muted-foreground">{t.unit}</span>
                </p>
                <p className="mt-1 flex items-center gap-1 text-sm font-medium text-[#0f7a55] dark:text-[#5bd0a3]">
                  <ArrowDownRightIcon className="size-4" />
                  {t.less(9)}
                </p>
              </div>
              <dl className="flex gap-8 text-end tabular-nums">
                <div>
                  <dt className="text-sm text-muted-foreground">{t.cost}</dt>
                  <dd className="text-lg font-medium">{t.price(month)}</dd>
                </div>
                <div>
                  <dt className="text-sm text-muted-foreground">{t.left}</dt>
                  <dd className="text-lg font-medium">{t.price((month / counted.length) * 31)}</dd>
                </div>
              </dl>
            </div>
            <DayByDay days={days} />
            <div className="border-t p-5">
              <h2 className="mb-3 font-medium">{t.what}</h2>
              <ul className="flex flex-col gap-3">
                {DRAWS.map((d) => ({ ...d, used: Math.round(d.part * month) })).map((d) => (
                  <li
                    key={d.name.en}
                    className="grid grid-cols-[5rem_1fr_4rem_3.5rem] items-center gap-3 tabular-nums"
                  >
                    <span className="truncate">{d.name[locale]}</span>
                    <Progress
                      value={d.used}
                      max={100}
                      color={d.color}
                      aria-label={d.name[locale]}
                    />
                    <span className="text-end font-medium">
                      {d.used} {t.unit}
                    </span>
                    <span className="flex items-center justify-end gap-0.5 text-sm text-muted-foreground">
                      {d.used > d.was ? (
                        <ArrowUpRightIcon className="size-3.5" />
                      ) : (
                        <ArrowDownRightIcon className="size-3.5" />
                      )}
                      {Math.abs(d.used - d.was)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          <div className="flex flex-col gap-5 max-sm:-order-1">
            <Card>
              <CardHeader>
                <CardTitle>{t.read}</CardTitle>
                <CardAction className="text-sm text-muted-foreground tabular-nums">
                  {t.was(reading(YESTERDAY, locale))}
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <NumberInput
                  value={now}
                  onValueChange={setNow}
                  min={YESTERDAY}
                  step={0.1}
                  aria-label={t.read}
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">
                    {now ? t.used(round(now - YESTERDAY)) : ""}
                  </span>
                  <Button disabled={!now || now === saved} onClick={() => setSaved(now!)}>
                    {t.save}
                  </Button>
                </div>
              </CardContent>
            </Card>
            <Card flush className="gap-0 max-sm:hidden">
              <h2 className="border-b px-4 py-2.5 text-sm font-medium">{t.last}</h2>
              <ul className="divide-y">
                {last.map((d) => (
                  <li
                    key={+d.day}
                    className="flex items-baseline justify-between px-4 py-2.5 tabular-nums"
                  >
                    <span>{long(d.day, locale)}</span>
                    <span>
                      <span className="me-3 text-sm text-muted-foreground">+{d.used}</span>
                      {reading(d.at, locale)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      </PageFrame>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
