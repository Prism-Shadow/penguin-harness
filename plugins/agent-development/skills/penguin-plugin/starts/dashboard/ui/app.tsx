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
  kindColorsOf,
  PageFrame,
  Progress,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
  useKitLocale,
  type ChartConfig,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Visit = { day: string; door: string; amount: number };

const en = {
  visitors: "Visitors",
  period: "Period",
  days: (count: number) => `${count} days`,
  people: (count: string) => `${count} people`,
  came: (from: string, to: string) => `came in from ${from} to ${to}`,
  more: (share: string, count: number) => `${share} more than the ${count} days before`,
  less: (share: string, count: number) => `${share} less than the ${count} days before`,
  same: (count: number) => `As many as the ${count} days before`,
  nothingBefore: (count: number) => `Nobody in the ${count} days before`,
  busiest: (day: string, count: string) => `Busiest on ${day}, with ${count}`,
  perDay: "Per day",
  perDoor: "Through which door",
  nothingNow: (from: string, to: string) => `Nobody from ${from} to ${to}`,
  lastOne: (day: string) => `The last count is from ${day}.`,
  empty: "Nobody counted yet",
  emptyHint: "The figures show here as soon as the first day is counted.",
  loadFailed: "The visitors couldn't be loaded",
  again: "Try again",
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    visitors: "到馆人数",
    period: "时间范围",
    days: (count) => `${count} 天`,
    people: (count) => `${count} 人`,
    came: (from, to) => `${from}至${to}到馆`,
    more: (share, count) => `比之前 ${count} 天多 ${share}`,
    less: (share, count) => `比之前 ${count} 天少 ${share}`,
    same: (count) => `和之前 ${count} 天持平`,
    nothingBefore: (count) => `之前 ${count} 天没有人来`,
    busiest: (day, count) => `${day}最忙，来了 ${count} 人`,
    perDay: "每天",
    perDoor: "从哪个门进来",
    nothingNow: (from, to) => `${from}至${to}没有人来`,
    lastOne: (day) => `最近一次记录是 ${day}。`,
    empty: "还没有记录人数",
    emptyHint: "记录第一天的人数后，这里会显示数据。",
    loadFailed: "人数加载失败",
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
    whole: number({}),
    percent: number({ style: "percent" }),
    short: number({ notation: "compact" }),
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" }),
  };
}

const total = (visits: Visit[]) => visits.reduce((sum, visit) => sum + visit.amount, 0);
/** The last `count` days as YYYY-MM-DD, the oldest first, `back` days ago. */
const lastDays = (count: number, back = 0) =>
  Array.from({ length: count }, (_, i) => {
    const day = new Date();
    day.setDate(day.getDate() - back - (count - 1 - i));
    return day.toLocaleDateString("sv");
  });
/** Adds up the visits that share a key, the largest first. */
function sums(visits: Visit[], key: (visit: Visit) => string) {
  const by = new Map<string, number>();
  for (const visit of visits) by.set(key(visit), (by.get(key(visit)) ?? 0) + visit.amount);
  return [...by].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
}

function App() {
  const { t, whole, percent, short, day: dayName } = useText();
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState("7");

  const load = () =>
    fetch("../api/visits")
      .then((answer) => (answer.ok ? answer.json() : Promise.reject(answer.status)))
      .then(
        (said: { visits: Visit[] }) => (setVisits(said.visits), setFailed(false)),
        () => setFailed(true),
      );
  useEffect(() => void load(), []);

  if (failed)
    return (
      <Page title={t.visitors}>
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
  if (visits === null) return <Waiting />;
  if (visits.length === 0)
    return (
      <Page title={t.visitors}>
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
  const now = visits.filter((visit) => days.includes(visit.day));
  const earlier = total(visits.filter((visit) => before.has(visit.day)));
  const change = earlier ? total(now) / earlier - 1 : null;
  const daily = days.map((day) => ({
    day,
    amount: total(now.filter((visit) => visit.day === day)),
  }));
  const doors = sums(now, (visit) => visit.door);
  const busiest = daily.reduce((most, one) => (one.amount > most.amount ? one : most));
  const colors = kindColorsOf([...new Set(visits.map((visit) => visit.door))].sort());
  const chart = {
    amount: { label: t.visitors, color: "var(--chart-1)" },
  } satisfies ChartConfig;

  return (
    <Page title={t.visitors}>
      <PageFrame>
        <Segmented value={period} onValueChange={setPeriod} aria-label={t.period}>
          <SegmentedItem value="7">{t.days(7)}</SegmentedItem>
          <SegmentedItem value="30">{t.days(30)}</SegmentedItem>
        </Segmented>
        {now.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{t.nothingNow(dayName(days[0]!), dayName(days.at(-1)!))}</EmptyTitle>
              <EmptyDescription>
                {t.lastOne(
                  dayName(
                    visits
                      .map((visit) => visit.day)
                      .sort()
                      .at(-1)!,
                  ),
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="flex flex-col gap-8">
            {/* The one answer the page is opened for: large, in an area of its own. Yours gets its own look. */}
            <section className="dark grid gap-x-10 gap-y-2 rounded-2xl bg-[#3b2f52] p-6 text-foreground sm:grid-cols-[auto_1fr] sm:items-end">
              <div>
                <h2 className="text-5xl leading-tight font-semibold tabular-nums sm:text-6xl sm:leading-tight">
                  {t.people(whole(total(now)))}
                </h2>
                <p className="text-base">{t.came(dayName(days[0]!), dayName(days.at(-1)!))}</p>
              </div>
              <div className="text-base">
                <p>
                  {change === null
                    ? t.nothingBefore(count)
                    : Math.round(change * 100) === 0
                      ? t.same(count)
                      : (change < 0 ? t.less : t.more)(percent(Math.abs(change)), count)}
                </p>
                <p>{t.busiest(dayName(busiest.day), whole(busiest.amount))}</p>
              </div>
            </section>

            <Section>
              <SectionHeader>
                <SectionTitle>{t.perDay}</SectionTitle>
              </SectionHeader>
              <SectionContent>
                <ChartContainer config={chart} className="aspect-auto h-64 w-full">
                  {/* Room on the right for half of the last date, also in large text. */}
                  <BarChart data={daily} margin={{ right: 20 }}>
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
                      width="auto"
                    />
                    <ChartTooltip
                      content={
                        <ChartTooltipContent
                          labelFormatter={(day) => dayName(String(day))}
                          valueFormatter={(amount) => whole(Number(amount))}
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
                <SectionTitle>{t.perDoor}</SectionTitle>
              </SectionHeader>
              <SectionContent>
                <ul className="grid gap-x-12 gap-y-5 pt-2 sm:grid-cols-2">
                  {doors.map((door) => (
                    <li key={door.name} className="flex flex-col gap-1.5">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="text-base font-medium">{door.name}</span>
                        <span className="tabular-nums">
                          {t.people(whole(door.amount))}{" "}
                          <span className="text-muted-foreground">
                            {percent(door.amount / Math.max(total(now), 1))}
                          </span>
                        </span>
                      </div>
                      <Progress
                        value={(100 * door.amount) / Math.max(total(now), 1)}
                        color={colors.get(door.name)}
                        aria-label={door.name}
                      />
                    </li>
                  ))}
                </ul>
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
    <Page title={t.visitors}>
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
