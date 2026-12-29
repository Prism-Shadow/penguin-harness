// A repair shop's bench: what lies here, how far it is, what is due. Rows of facts with the next step on each.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BanknoteIcon, CalendarClockIcon, CheckIcon, PhoneIcon, UserRoundIcon } from "lucide-react";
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
    phone: "尾号 5521",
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
    phone: "尾号 0047",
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
    phone: "尾号 7716",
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
    phone: "尾号 3390",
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
    phone: "尾号 2093",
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
    phone: "尾号 8820",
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
    phone: "尾号 6072",
    due: "1月8日",
    days: 11,
    price: 150,
    stage: "quote",
  },
];
const TONE = { ready: "teal", bench: "blue", quote: "violet" } as const;
const money = (n: number) => `¥${n.toLocaleString()}`;

const Count = ({ of }: { of: number }) => (
  <span className="ms-1.5 font-normal tabular-nums opacity-75 max-sm:hidden">{of}</span>
);

function App() {
  const t = TEXT[useKitLocale()];
  const [all, setAll] = useState(START);
  const [show, setShow] = useState<"all" | Stage>("all");
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState<string[]>(["胶干透了", "Glue holds"]);
  // The first on the bench has the tag; when it is done, the next one takes it.
  const now = all.find((r) => r.stage === "bench");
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
        <div className={now ? "grid items-start gap-5 md:grid-cols-[18rem_1fr] md:gap-7" : ""}>
          {now ? (
            // ui-allow hand-box: the repair that is due now, as the tag that hangs from it, in the color of varnish
            <aside className="flex flex-col gap-4 rounded-b-2xl bg-[#f6cf94] px-5 pt-4 pb-5 max-md:rounded-t-2xl md:[clip-path:polygon(2.75rem_0,calc(100%-2.75rem)_0,100%_2.75rem,100%_100%,0_100%,0_2.75rem)] md:sticky md:top-5 md:gap-6 md:px-6 md:pb-6 dark:bg-[#5a3a16]">
              {/* ui-allow hand-box: the hole the tag hangs by */}
              <span className="size-5 self-center rounded-full bg-background max-md:hidden" />
              <div>
                <p className="font-medium">
                  {now.days > 0
                    ? `${now.due} · ${t.left(now.days)}`
                    : `${t.today} · ${now.due.split(" ")[1]}`}
                </p>
                <h1 className="text-4xl md:mt-1">{now.what}</h1>
                <p className="mt-1 text-lg tabular-nums">
                  {now.no} · {now.fault}
                </p>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 md:flex-col">
                <IconText icon={<UserRoundIcon />}>{now.who}</IconText>
                <span className="max-md:hidden">
                  <IconText icon={<PhoneIcon />}>{now.phone}</IconText>
                </span>
                <IconText icon={<BanknoteIcon />}>{money(now.price!)}</IconText>
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2.5 border-t-2 border-dashed border-background pt-4 md:flex-col">
                <h2 className="w-full text-sm font-medium max-md:hidden">{t.parts}</h2>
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
              <div className="flex gap-2 md:mt-2">
                <Button
                  size="lg"
                  className="flex-1"
                  onClick={() => {
                    step(now);
                    setChecked([]);
                  }}
                >
                  <CheckIcon />
                  {t.next.bench}
                </Button>
                <Button size="lg" variant="outline">
                  <PhoneIcon />
                  {t.call}
                </Button>
              </div>
            </aside>
          ) : null}
          <div className="flex min-w-0 flex-col gap-5">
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
                className="w-full lg:w-44"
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
                          {t.open}{" "}
                          <span className="font-medium text-foreground">{money(owed)}</span>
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
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
                              <IconText icon={<UserRoundIcon />}>{r.who}</IconText>
                              <IconText
                                icon={<CalendarClockIcon />}
                                className={r.days < 0 ? "text-[#b4530a] dark:text-[#f5a35c]" : ""}
                              >
                                {t.left(r.days)}
                              </IconText>
                              <span className="max-lg:hidden">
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
        </div>
      </PageFrame>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
