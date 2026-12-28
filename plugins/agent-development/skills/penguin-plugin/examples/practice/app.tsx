// Pieces to practise: the list at the left, one of them open at the right with what helps while the hands are busy.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { CheckIcon, ChevronLeftIcon, PauseIcon, PlayIcon } from "lucide-react";
import {
  AppTitleRow,
  Button,
  Card,
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
  type KindColor,
  type KitLocale,
  NumberInput,
  Progress,
  useKitLocale,
} from "@prismshadow/penguin-kit";

type Part = { bars: string; name: string; tempo: number; note?: string };
type Piece = {
  id: string;
  name: string;
  by: string;
  key: string;
  color: string;
  kind: KindColor;
  goal: number;
  minutes: number;
  parts: Part[];
  said: { day: string; text: string }[];
};

const en = {
  name: "Practice",
  list: "All pieces",
  add: "New piece",
  concert: (n: number) => `Concert in ${n} days`,
  goal: "goal",
  bpm: "beats a minute",
  start: "Start the beat",
  stop: "Stop",
  parts: "Passages",
  safe: (a: number, b: number) => `${a} of ${b} at full speed`,
  last: "This week",
  min: "min",
  today: "today",
  days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  lesson: "What the teacher said",
  hint: "A passage counts as safe at the goal.",
  raise: "+4",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "练琴",
    list: "全部曲目",
    add: "加一首",
    concert: (n) => `离演出还有 ${n} 天`,
    goal: "目标",
    bpm: "每分钟拍数",
    start: "开节拍",
    stop: "停",
    parts: "段落",
    safe: (a, b) => `${b} 段里 ${a} 段到速`,
    last: "这一周",
    min: "分钟",
    today: "今天",
    days: ["一", "二", "三", "四", "五", "六", "日"],
    lesson: "老师说的",
    hint: "练到目标速度就算稳了。",
    raise: "+4",
  },
};

const PIECES: Piece[] = [
  {
    id: "a",
    name: "G 大调小步舞曲",
    by: "佩措尔德",
    key: "G",
    color: "#2f7d6b",
    kind: "teal",
    goal: 116,
    minutes: 25,
    parts: [
      { bars: "1–8", name: "主题", tempo: 116 },
      { bars: "9–16", name: "主题再现", tempo: 116 },
      { bars: "17–24", name: "左手换把", tempo: 92, note: "第 20 小节 4 指先到" },
      { bars: "25–32", name: "结尾上行", tempo: 76, note: "慢练，不踩踏板" },
    ],
    said: [
      { day: "12月23日", text: "第 17 小节起左手提前半拍准备，手腕别抬。" },
      { day: "12月16日", text: "主题第二遍弹弱一点，和第一遍分开。" },
    ],
  },
  {
    id: "b",
    name: "致爱丽丝",
    by: "贝多芬",
    key: "a",
    color: "#c2543d",
    kind: "orange",
    goal: 72,
    minutes: 40,
    parts: [
      { bars: "1–22", name: "主题", tempo: 72 },
      { bars: "23–37", name: "F 大调段", tempo: 54 },
      { bars: "59–76", name: "低音重复", tempo: 60 },
    ],
    said: [{ day: "12月9日", text: "低音重复段手指贴键。" }],
  },
  {
    id: "c",
    name: "月光 第一乐章",
    by: "贝多芬",
    key: "♯c",
    color: "#3f5fa8",
    kind: "blue",
    goal: 54,
    minutes: 15,
    parts: [
      { bars: "1–27", name: "前半", tempo: 50 },
      { bars: "28–69", name: "后半", tempo: 40 },
    ],
    said: [],
  },
  {
    id: "d",
    name: "平湖秋月",
    by: "陈培勋",
    key: "♭D",
    color: "#8a5a9e",
    kind: "violet",
    goal: 60,
    minutes: 0,
    parts: [{ bars: "1–20", name: "引子", tempo: 48 }],
    said: [],
  },
  {
    id: "e",
    name: "Arabesque No. 1",
    by: "Debussy",
    key: "E",
    color: "#b98518",
    kind: "olive",
    goal: 96,
    minutes: 10,
    parts: [{ bars: "1–16", name: "三对二", tempo: 60 }],
    said: [],
  },
  {
    id: "f",
    name: "车尔尼 599 第 38 条",
    by: "Czerny",
    key: "C",
    color: "#5d6b78",
    kind: "green",
    goal: 120,
    minutes: 20,
    parts: [{ bars: "1–16", name: "全曲", tempo: 108 }],
    said: [],
  },
];
const WEEK = [35, 20, 0, 45, 30, 50, 15];
const safe = (p: Piece) => p.parts.filter((x) => x.tempo >= p.goal).length;

function App() {
  const t = TEXT[useKitLocale()];
  const [id, setId] = useState("a");
  const [open, setOpen] = useState(true);
  const [pieces, setPieces] = useState(PIECES);
  const [at, setAt] = useState(2);
  const [beat, setBeat] = useState(-1);
  const piece = pieces.find((p) => p.id === id)!;
  const part = piece.parts[Math.min(at, piece.parts.length - 1)]!;
  const on = beat >= 0;
  useEffect(() => {
    if (!on) return;
    const x = setInterval(() => setBeat((b) => (b + 1) % 2), 60000 / part.tempo);
    return () => clearInterval(x);
  }, [on, part.tempo]);
  const tempo = (to: number) =>
    setPieces((was) =>
      was.map((p) =>
        p === piece
          ? { ...p, parts: p.parts.map((x) => (x === part ? { ...x, tempo: to } : x)) }
          : p,
      ),
    );

  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={t.name}
        status={t.concert(12)}
        buttons={[{ id: "add", label: t.add, primary: true, onPress: () => {} }]}
      />
      <div className="grid min-h-0 flex-1 grid-rows-[1fr_auto] md:grid-cols-[17rem_1fr] md:grid-rows-1 lg:grid-cols-[17rem_1fr_17rem]">
        <nav
          className={`overflow-y-auto border-e bg-surface p-2 lg:row-auto md:row-span-2 ${open ? "max-md:hidden" : ""}`}
        >
          {pieces.map((p) => (
            <Item key={p.id} size="sm" selected={p === piece}>
              {/* ui-allow hand-box: the key of the piece on its own color, as on the spine of the music */}
              <span
                className="grid size-10 shrink-0 place-items-center rounded-lg font-serif text-lg text-white"
                style={{ background: p.color }}
              >
                {p.key}
              </span>
              <ItemContent>
                <ItemTitle
                  render={
                    <button
                      type="button"
                      aria-current={p === piece || undefined}
                      onClick={() => {
                        setId(p.id);
                        setAt(0);
                        setOpen(true);
                      }}
                    />
                  }
                >
                  {p.name}
                </ItemTitle>
                <ItemDescription>{p.by}</ItemDescription>
              </ItemContent>
              <span className="text-sm text-muted-foreground tabular-nums">
                {safe(p)}/{p.parts.length}
              </span>
            </Item>
          ))}
        </nav>
        <main className="min-h-0 overflow-y-auto">
          <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-4 md:px-6">
            <Button
              variant="ghost"
              size="sm"
              className="-ms-2 self-start md:hidden"
              onClick={() => setOpen(false)}
            >
              <ChevronLeftIcon />
              {t.list}
            </Button>
            <header className="flex items-end justify-between gap-4">
              <div>
                <p className="text-sm text-muted-foreground">
                  {piece.by} · {t.safe(safe(piece), piece.parts.length)}
                </p>
                <h1 className="text-2xl font-semibold md:text-3xl">{piece.name}</h1>
              </div>
              <div className="flex items-end gap-1.5 max-sm:hidden" aria-label={t.last}>
                {WEEK.map((m, i) => (
                  <span
                    key={i}
                    className="flex flex-col items-center gap-1 text-xs text-muted-foreground"
                  >
                    {/* ui-allow hand-box: a bar of the week, too small for a chart */}
                    <span
                      className="w-4 rounded-sm"
                      style={{
                        height: Math.max(m * 0.8, 2),
                        background: i === 6 ? piece.color : "var(--border)",
                      }}
                    />
                    {t.days[i]}
                  </span>
                ))}
              </div>
            </header>
            <Card flush className="gap-0">
              <h2 className="flex items-baseline justify-between border-b px-4 py-2.5 text-sm font-medium">
                {t.parts}
                <span className="font-normal text-muted-foreground max-sm:hidden">{t.bpm}</span>
              </h2>
              <ul className="divide-y">
                {piece.parts.map((x, i) => (
                  <li key={x.bars} className="flex items-center gap-3 px-4 py-3 sm:gap-4">
                    <Button
                      variant={x === part ? "default" : "outline"}
                      size="icon-sm"
                      aria-label={`${t.start} ${x.bars}`}
                      onClick={() => {
                        setAt(i);
                        setBeat(0);
                      }}
                    >
                      <PlayIcon />
                    </Button>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        {x.name}
                        <span className="ms-2 text-sm font-normal text-muted-foreground tabular-nums">
                          {x.bars}
                        </span>
                      </p>
                      {x.note ? <p className="text-sm text-muted-foreground">{x.note}</p> : null}
                    </div>
                    <Progress
                      className="w-40 max-sm:hidden"
                      value={x.tempo}
                      max={piece.goal}
                      color={piece.kind}
                      aria-label={x.name}
                    />
                    {x.tempo >= piece.goal ? (
                      <span className="flex items-center sm:w-28 justify-end gap-1 font-medium tabular-nums">
                        <CheckIcon className="size-4" style={{ color: piece.color }} />
                        {x.tempo}
                      </span>
                    ) : x === part ? (
                      <NumberInput
                        className="w-28"
                        value={x.tempo}
                        min={40}
                        max={piece.goal}
                        step={4}
                        onValueChange={(v) => v && tempo(v)}
                        aria-label={t.bpm}
                      />
                    ) : (
                      <span className="text-end sm:w-28 tabular-nums">{x.tempo}</span>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
            <Card flush className="gap-0">
              <h2 className="border-b px-4 py-2.5 text-sm font-medium">{t.lesson}</h2>
              <ul className="divide-y">
                {piece.said.map((x) => (
                  <li key={x.day} className="flex gap-4 px-4 py-3">
                    <span className="w-20 shrink-0 text-muted-foreground tabular-nums">
                      {x.day}
                    </span>
                    <span>{x.text}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </main>
        <aside
          // ui-allow hand-box: the metronome, as high as the window; on a phone it lies under the thumb
          className={`flex items-center gap-4 px-5 py-3 text-white lg:flex-col lg:items-stretch lg:gap-0 lg:p-6 ${open ? "" : "max-md:hidden"}`}
          style={{ background: piece.color }}
        >
          <div className="min-w-0 flex-1 lg:flex-none">
            <p className="text-sm">{part.bars}</p>
            <p className="truncate text-lg font-semibold lg:text-2xl">{part.name}</p>
            <p className="text-sm max-lg:hidden">{part.note ?? `${t.goal} ${piece.goal}`}</p>
          </div>
          <svg viewBox="0 0 200 250" className="my-auto max-h-72 min-h-0 max-lg:hidden" aria-hidden>
            <path d="M72 14h56l50 222H22z" fill="currentColor" opacity=".16" />
            <path d="M38 166h124l16 70H22z" fill="currentColor" opacity=".2" />
            {[50, 68, 86, 104, 122, 140].map((y) => (
              <path key={y} d={`M92 ${y}h16`} stroke="currentColor" strokeWidth="2" opacity=".5" />
            ))}
            <g
              className="transition-transform ease-in-out motion-reduce:transition-none"
              style={{
                transformOrigin: "100px 200px",
                transform: `rotate(${on ? (beat % 2 ? 20 : -20) : 0}deg)`,
                transitionDuration: `${60000 / part.tempo}ms`,
              }}
            >
              <path d="M100 200V26" stroke="currentColor" strokeWidth="5" strokeLinecap="round" />
              <path d={`M84 ${150 - part.tempo * 0.7}h32l-6 24h-20z`} fill="currentColor" />
            </g>
          </svg>
          <p className="flex items-baseline gap-2">
            <span className="text-4xl tabular-nums lg:text-7xl">{part.tempo}</span>
            <span className="text-sm lg:text-lg">/ {piece.goal}</span>
          </p>
          <Button
            size="lg"
            variant="secondary"
            className="lg:mt-4"
            onClick={() => setBeat(on ? -1 : 0)}
          >
            {on ? <PauseIcon /> : <PlayIcon />}
            {on ? t.stop : t.start}
          </Button>
        </aside>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
