// A repair shop's bench: what lies here, how far it is, what is due. Rows of facts with the next step on each.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CalendarClockIcon, CheckIcon, PhoneIcon, UserRoundIcon } from "lucide-react";
import {
  AppTitleRow,
  Badge,
  Button,
  Card,
  Checkbox,
  IconText,
  PageFrame,
  SearchInput,
  Segmented,
  SegmentedItem,
  useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Stage = "ready" | "bench" | "quote";
type Repair = {
  id: string;
  no: number;
  what: string;
  fault: string;
  who: string;
  phone: string;
  due: string;
  days: number;
  price: number | null;
  stage: Stage;
  parts?: string;
};

const en = {
  name: "Repair bench",
  add: "Take one in",
  today: "Due today",
  left: (n: number) => (n === 0 ? "today" : n < 0 ? `${-n} days late` : `in ${n} days`),
  stages: { ready: "Ready to collect", bench: "On the bench", quote: "Waiting for a yes" },
  all: "All",
  next: { ready: "Collected", bench: "Done", quote: "They said yes" },
  call: "Call",
  search: "Name, number or instrument",
  open: "still to be paid",
  parts: "Before it goes back",
  steps: ["Glue holds", "Strings tuned", "Case cleaned"],
  free: "no price yet",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "琴修",
    add: "收一件",
    today: "今天要交",
    left: (n) => (n === 0 ? "今天" : n < 0 ? `晚了 ${-n} 天` : `还有 ${n} 天`),
    stages: { ready: "等人来取", bench: "正在修", quote: "等答复" },
    all: "全部",
    next: { ready: "已取走", bench: "修好了", quote: "同意修" },
    call: "打电话",
    search: "姓名、单号或乐器",
    open: "取件时收",
    parts: "交件前检查",
    steps: ["胶干透了", "弦调准了", "琴盒擦过"],
    free: "还没报价",
  },
};

const START: Repair[] = [
  {
    id: "a",
    no: 218,
    what: "大提琴",
    fault: "面板开裂，补胶加衬条",
    who: "沈一鸣",
    phone: "138 0013 5521",
    due: "12月28日 17:00",
    days: 0,
    price: 860,
    stage: "bench",
  },
  {
    id: "b",
    no: 221,
    what: "小提琴",
    fault: "换弦轴两根，调音柱",
    who: "周可",
    phone: "136 2218 0047",
    due: "12月30日",
    days: 2,
    price: 240,
    stage: "bench",
  },
  {
    id: "c",
    no: 223,
    what: "民谣吉他",
    fault: "琴颈前弯，调钢筋",
    who: "Marta Oliveira",
    phone: "159 0400 7716",
    due: "1月2日",
    days: 5,
    price: 180,
    stage: "bench",
  },
  {
    id: "d",
    no: 214,
    what: "二胡",
    fault: "换蟒皮",
    who: "何桂芬",
    phone: "137 7102 3390",
    due: "12月26日",
    days: -2,
    price: 420,
    stage: "ready",
  },
  {
    id: "e",
    no: 216,
    what: "尤克里里",
    fault: "补品丝，抛光",
    who: "林小满",
    phone: "188 1640 2093",
    due: "12月27日",
    days: -1,
    price: 90,
    stage: "ready",
  },
  {
    id: "f",
    no: 224,
    what: "单簧管",
    fault: "按键漏气，要换全套皮垫",
    who: "市二中乐团",
    phone: "021 6431 8820",
    due: "1月6日",
    days: 9,
    price: null,
    stage: "quote",
  },
  {
    id: "g",
    no: 225,
    what: "琵琶",
    fault: "第三品脱落",
    who: "顾雨桐",
    phone: "135 8841 6072",
    due: "1月8日",
    days: 11,
    price: 150,
    stage: "quote",
  },
];
const TONE = { ready: "teal", bench: "blue", quote: "violet" } as const;
const money = (n: number) => `¥${n.toLocaleString()}`;

const Count = ({ of }: { of: number }) => (
  <span className="ms-1.5 font-normal tabular-nums opacity-60 max-sm:hidden">{of}</span>
);

function App() {
  const t = TEXT[useKitLocale()];
  const [all, setAll] = useState(START);
  const [show, setShow] = useState<"all" | Stage>("all");
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<string[]>(["胶干透了", "Glue holds"]);
  const now = all.find((r) => r.stage === "bench" && r.days <= 0);
  const step = (r: Repair) =>
    setAll((was) =>
      r.stage === "ready"
        ? was.filter((x) => x !== r)
        : was.map((x) => (x === r ? { ...x, stage: r.stage === "quote" ? "bench" : "ready" } : x)),
    );
  const fits = (r: Repair) =>
    r !== now &&
    `${r.no} ${r.what} ${r.who} ${r.fault}`.toLowerCase().includes(query.trim().toLowerCase());
  const owed = all.filter((r) => r.stage === "ready").reduce((sum, r) => sum + (r.price ?? 0), 0);

  return (
    <>
      <AppTitleRow
        title={t.name}
        buttons={[{ id: "add", label: t.add, primary: true, onPress: () => {} }]}
      />
      <PageFrame>
        <div className="flex flex-col gap-5">
          {now ? (
            // ui-allow hand-box: the repair that is due now, on the color of varnish; dark turns its parts light
            <section className="dark grid rounded-2xl bg-[#43231a] text-foreground md:grid-cols-[1fr_15rem]">
              <div className="flex flex-col gap-3.5 p-5">
                <div className="flex flex-col gap-1">
                  <p className="text-sm font-medium text-[#f5a35c]">
                    {t.today} · {now.due.split(" ")[1]}
                  </p>
                  <h1 className="text-3xl font-semibold">
                    {now.what}
                    <span className="ms-2 font-normal text-muted-foreground tabular-nums">
                      {now.no}
                    </span>
                  </h1>
                  <p>{now.fault}</p>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <IconText icon={<UserRoundIcon />}>{now.who}</IconText>
                  <IconText icon={<PhoneIcon />}>{now.phone}</IconText>
                  <span className="font-medium text-foreground tabular-nums">
                    {money(now.price!)}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button onClick={() => step(now)}>
                    <CheckIcon />
                    {t.next.bench}
                  </Button>
                  <Button variant="outline">
                    <PhoneIcon />
                    {t.call}
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2.5 border-t border-white/15 px-5 py-4 md:flex-col md:border-s md:border-t-0">
                <h2 className="w-full text-sm text-muted-foreground">{t.parts}</h2>
                {t.steps.map((s) => (
                  <label key={s} className="flex items-center gap-2.5">
                    <Checkbox
                      checked={checked.includes(s)}
                      onCheckedChange={(on) =>
                        setChecked((was) => (on ? [...was, s] : was.filter((x) => x !== s)))
                      }
                    />
                    {s}
                  </label>
                ))}
              </div>
            </section>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Segmented
              value={show}
              onValueChange={(v) => setShow(v as typeof show)}
              aria-label={t.name}
            >
              <SegmentedItem value="all">
                {t.all}
                <Count of={all.length} />
              </SegmentedItem>
              {(["ready", "bench", "quote"] as const).map((s) => (
                <SegmentedItem key={s} value={s}>
                  {t.stages[s]}
                  <Count of={all.filter((r) => r.stage === s).length} />
                </SegmentedItem>
              ))}
            </Segmented>
            <SearchInput
              aria-label={t.search}
              placeholder={t.search}
              value={query}
              onValueChange={setQuery}
              className="w-full sm:w-60"
            />
          </div>
          {(["ready", "bench", "quote"] as const)
            .filter((s) => show === "all" || show === s)
            .map((s) => {
              const rows = all.filter((r) => r.stage === s && fits(r));
              return rows.length === 0 ? null : (
                <Card key={s} flush className="gap-0">
                  <h2 className="flex items-center gap-2 border-b px-4 py-2.5 text-sm font-medium">
                    <Badge color={TONE[s]}>{t.stages[s]}</Badge>
                    {s === "ready" ? (
                      <span className="ms-auto font-normal text-muted-foreground tabular-nums">
                        {t.open} <span className="font-medium text-foreground">{money(owed)}</span>
                      </span>
                    ) : null}
                  </h2>
                  <ul className="divide-y">
                    {rows.map((r) => (
                      <li key={r.id} className="flex items-center gap-4 px-4 py-3">
                        <span className="w-10 shrink-0 text-lg font-semibold tabular-nums">
                          {r.no}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <p className="truncate">
                            <span className="font-medium">{r.what}</span>
                            <span className="ms-2 text-muted-foreground max-sm:hidden">
                              {r.fault}
                            </span>
                          </p>
                          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-muted-foreground">
                            <IconText icon={<UserRoundIcon />}>{r.who}</IconText>
                            <IconText
                              icon={<CalendarClockIcon />}
                              className={r.days < 0 ? "text-[#b4530a] dark:text-[#f5a35c]" : ""}
                            >
                              {t.left(r.days)}
                            </IconText>
                            <span className="max-sm:hidden">
                              <IconText icon={<PhoneIcon />}>{r.phone}</IconText>
                            </span>
                          </div>
                        </div>
                        <span className="w-20 text-end font-medium tabular-nums max-sm:hidden">
                          {r.price === null ? (
                            <span className="text-sm font-normal text-muted-foreground">
                              {t.free}
                            </span>
                          ) : (
                            money(r.price)
                          )}
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          className="shrink-0 sm:w-24"
                          onClick={() => step(r)}
                        >
                          {t.next[s]}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </Card>
              );
            })}
        </div>
      </PageFrame>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
