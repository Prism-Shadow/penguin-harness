// Figures at a glance: totals, how they moved, and what they are made of.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChartColumnIcon } from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  Segmented,
  SegmentedItem,
  Spinner,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type ChartConfig,
} from "@prismshadow/penguin-kit";

type Sale = { day: string; product: string; amount: number };

const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });
const percent = new Intl.NumberFormat(undefined, { style: "percent" });
const short = new Intl.NumberFormat(undefined, { notation: "compact" });
const total = (sales: Sale[]) => sales.reduce((sum, sale) => sum + sale.amount, 0);
const dayName = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

const chart = { amount: { label: "Sales", color: "var(--chart-1)" } } satisfies ChartConfig;

function App() {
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
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyTitle>The sales couldn't be loaded</EmptyTitle>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => void load()}>Try again</Button>
        </EmptyContent>
      </Empty>
    );
  if (sales === null) return <Spinner className="m-6" />;
  if (sales.length === 0)
    return (
      <Empty className="min-h-dvh">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ChartColumnIcon />
          </EmptyMedia>
          <EmptyTitle>No sales yet</EmptyTitle>
          <EmptyDescription>They show here as soon as the first one is recorded.</EmptyDescription>
        </EmptyHeader>
      </Empty>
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

  return (
    <PageFrame>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Sales</PageHeaderTitle>
          <PageHeaderDescription>
            {dayName(days[0]!)} to {dayName(days.at(-1)!)}
          </PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Segmented value={period} onValueChange={setPeriod} aria-label="Period">
            <SegmentedItem value="7">7 days</SegmentedItem>
            <SegmentedItem value="30">30 days</SegmentedItem>
          </Segmented>
        </PageHeaderActions>
      </PageHeader>

      <div className="flex flex-col gap-4">
        <StatGroup columns={3}>
          <Stat variant="outline">
            <StatLabel>Sales</StatLabel>
            <StatValue>{money.format(total(now))}</StatValue>
            <StatDescription>
              {change === null
                ? `Nothing in the ${count} days before`
                : `${percent.format(Math.abs(change))} ${change < 0 ? "less" : "more"} than the ${count} days before`}
            </StatDescription>
          </Stat>
          <Stat variant="outline">
            <StatLabel>Orders</StatLabel>
            <StatValue>{now.length}</StatValue>
            <StatDescription>
              {now.length ? `${money.format(total(now) / now.length)} each on average` : "None"}
            </StatDescription>
          </Stat>
          <Stat variant="outline">
            <StatLabel>Best product</StatLabel>
            <StatValue>{best?.name ?? "None"}</StatValue>
            <StatDescription>{best ? money.format(best.amount) : "No sales"}</StatDescription>
          </Stat>
        </StatGroup>

        <Card>
          <CardHeader>
            <CardTitle>Per day</CardTitle>
          </CardHeader>
          <CardContent>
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
                  tickFormatter={(amount) => short.format(Number(amount))}
                  tickLine={false}
                  axisLine={false}
                  width={40}
                />
                <ChartTooltip
                  content={
                    <ChartTooltipContent
                      labelFormatter={(day) => dayName(String(day))}
                      valueFormatter={(amount) => money.format(Number(amount))}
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
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Per product</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead className="text-right">Sales</TableHead>
                  <TableHead className="text-right">Share</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {products.map((product) => (
                  <TableRow key={product.name}>
                    <TableCell>{product.name}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {money.format(product.amount)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {percent.format(product.amount / total(now))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </PageFrame>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
