// Conversations written down: what was said, who said it, and the passages worth quoting, each ready to copy.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookmarkIcon,
  ChevronLeftIcon,
  ClockIcon,
  MapPinIcon,
  PlayIcon,
  UsersIcon,
} from "lucide-react";
import {
  AppTitleRow,
  Button,
  CopyButton,
  IconText,
  Item,
  ItemContent,
  ItemTitle,
  type KitLocale,
  SearchInput,
  Segmented,
  SegmentedItem,
  Toggle,
  useKitLocale,
} from "@prismshadow/penguin-kit";

const en = {
  name: "Interviews",
  list: "All interviews",
  add: "New recording",
  search: "Search what was said",
  all: "Everything",
  kept: "Kept passages",
  copy: "Copy all kept",
  play: "Play",
  keep: "Keep",
  kepts: (n: number) => (n === 1 ? "1 kept" : `${n} kept`),
  min: "min",
  none: "Nothing kept yet. Press Keep beside a passage.",
  me: "Me",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    name: "访谈",
    list: "全部访谈",
    add: "加一段录音",
    search: "搜说过的话",
    all: "全文",
    kept: "摘下的",
    copy: "复制摘下的",
    play: "播放",
    keep: "摘下",
    kepts: (n) => `摘了 ${n} 段`,
    min: "分钟",
    none: "还没有摘下的。点一段旁边的“摘下”。",
    me: "我",
  },
};

type Said = { at: string; me?: boolean; text: string; kept?: boolean };
type Talk = {
  id: string;
  who: string;
  role: string;
  day: string;
  place: string;
  minutes: number;
  first: string;
  said: Said[];
  kept: number;
};
const TALKS: Talk[] = [
  {
    id: "a",
    who: "蒋秀兰",
    role: "老茶馆第三代掌柜",
    day: "12月21日",
    place: "大井街 9 号",
    minutes: 48,
    first: "水要滚第二道，第一道是洗杯子的。",
    kept: 0,
    said: [
      { at: "02:14", me: true, text: "这间茶馆是什么时候开的？" },
      {
        at: "02:20",
        kept: true,
        text: "我外公民国三十六年盘下来的，那时候只有四张桌子。招牌是请街口写对子的先生写的，没收钱，喝了一年的茶抵掉了。",
      },
      { at: "03:05", me: true, text: "四张桌子怎么养活一家人？" },
      {
        at: "03:11",
        text: "养不活的。外婆在后面做酱菜，早上卖茶，下午卖酱菜。后来酱菜卖得比茶好，外公还生过气，说人家是来喝茶的，不是来吃咸的。",
      },
      {
        at: "04:32",
        kept: true,
        text: "水要滚第二道，第一道是洗杯子的。现在的人等不及，我就跟他们讲，你坐下来，水自己会开。",
      },
      { at: "05:47", me: true, text: "老客人还来吗？" },
      {
        at: "05:52",
        text: "还有七个。原来早上五点半就坐满了，现在六点半开门也来得及。他们自己带杯子，我记得哪个是哪个的。",
      },
      { at: "07:18", text: "去年走了一个，他的杯子我还放在架子上，没有收。" },
    ],
  },
  {
    id: "b",
    who: "Tomás Ferreira",
    role: "修钟表的人",
    day: "12月17日",
    place: "里斯本，视频",
    minutes: 36,
    first: "A clock that is five minutes wrong is still honest.",
    kept: 4,
    said: [],
  },
  {
    id: "c",
    who: "罗志远",
    role: "渡口最后一任船工",
    day: "12月9日",
    place: "沙洲村",
    minutes: 72,
    first: "桥通了那天，我也是走桥回家的。",
    kept: 6,
    said: [],
  },
  {
    id: "d",
    who: "阿依努尔",
    role: "地毯织工",
    day: "11月30日",
    place: "和田",
    minutes: 55,
    first: "图案不用记，手记得。",
    kept: 3,
    said: [],
  },
  {
    id: "e",
    who: "方敏",
    role: "电影院放映员",
    day: "11月22日",
    place: "工人文化宫",
    minutes: 41,
    first: "胶片断过一次，全场给我鼓掌。",
    kept: 2,
    said: [],
  },
];

function App() {
  const t = TEXT[useKitLocale()];
  const [id, setId] = useState("a");
  const [only, setOnly] = useState("all");
  const [open, setOpen] = useState(true);
  const [talks, setTalks] = useState(TALKS);
  const talk = talks.find((x) => x.id === id)!;
  const kept = talk.said.filter((s) => s.kept);
  const count = (x: Talk) => (x.said.length ? x.said.filter((s) => s.kept).length : x.kept);
  const keep = (s: Said) =>
    setTalks((was) =>
      was.map((x) =>
        x === talk ? { ...x, said: x.said.map((y) => (y === s ? { ...y, kept: !y.kept } : y)) } : x,
      ),
    );

  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={t.name}
        buttons={[{ id: "add", label: t.add, primary: true, onPress: () => {} }]}
      />
      <div className="grid min-h-0 flex-1 md:grid-cols-[19rem_1fr]">
        <nav
          className={`flex min-h-0 flex-col gap-2 border-e bg-surface p-3 ${open ? "max-md:hidden" : ""}`}
        >
          <SearchInput aria-label={t.search} placeholder={t.search} />
          <div className="flex flex-col gap-1 overflow-y-auto">
            {talks.map((x) => (
              <Item key={x.id} size="sm" selected={x === talk}>
                <ItemContent>
                  <span className="flex items-baseline justify-between gap-2">
                    <ItemTitle
                      render={
                        <button
                          type="button"
                          aria-current={x === talk || undefined}
                          onClick={() => {
                            setId(x.id);
                            setOpen(true);
                          }}
                        />
                      }
                    >
                      {x.who}
                    </ItemTitle>
                    <span className="shrink-0 text-xs text-muted-foreground">{x.day}</span>
                  </span>
                  <span className="line-clamp-1 text-sm">{x.first}</span>
                  <span className="text-xs text-muted-foreground">
                    {x.minutes} {t.min} · {t.kepts(count(x))}
                  </span>
                </ItemContent>
              </Item>
            ))}
          </div>
        </nav>
        <main className="flex min-h-0 min-w-0 flex-col">
          <header className="flex flex-col gap-3 border-b px-4 py-4 md:px-8">
            <Button
              variant="ghost"
              size="sm"
              className="-ms-2 self-start md:hidden"
              onClick={() => setOpen(false)}
            >
              <ChevronLeftIcon />
              {t.list}
            </Button>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <h1 className="text-2xl font-semibold">{talk.who}</h1>
              <p className="text-muted-foreground">{talk.role}</p>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 text-sm text-muted-foreground">
              <IconText icon={<ClockIcon />}>
                {talk.day} · {talk.minutes} {t.min}
              </IconText>
              <IconText icon={<MapPinIcon />}>{talk.place}</IconText>
              <span className="max-sm:hidden">
                <IconText icon={<UsersIcon />}>2</IconText>
              </span>
              <div className="flex items-center gap-2 sm:ms-auto">
                <Segmented
                  size="sm"
                  value={only}
                  onValueChange={(v) => setOnly(String(v))}
                  aria-label={t.name}
                >
                  <SegmentedItem value="all">{t.all}</SegmentedItem>
                  <SegmentedItem value="kept">
                    {t.kept} {kept.length}
                  </SegmentedItem>
                </Segmented>
                <CopyButton
                  size="sm"
                  variant="outline"
                  value={kept.map((s) => `“${s.text}” — ${talk.who}, ${s.at}`).join("\n\n")}
                >
                  {t.copy}
                </CopyButton>
              </div>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 md:px-8">
            <ol className="flex max-w-3xl flex-col">
              {(only === "kept" ? kept : talk.said).map((s) => (
                <li
                  key={s.at}
                  className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 py-2.5 md:grid-cols-[4rem_1fr_auto]"
                >
                  <Button
                    variant="ghost"
                    size="xs"
                    className="justify-self-start tabular-nums text-muted-foreground max-md:hidden"
                    aria-label={`${t.play} ${s.at}`}
                  >
                    <PlayIcon />
                    {s.at}
                  </Button>
                  <p
                    className={`leading-relaxed ${s.me ? "text-muted-foreground" : ""} ${s.kept ? "border-s-3 border-[#d99a1c] ps-3.5" : ""}`}
                  >
                    {s.me ? <span className="me-2 font-medium">{t.me}</span> : null}
                    {s.text}
                  </p>
                  {s.me ? (
                    <span />
                  ) : (
                    <Toggle
                      size="sm"
                      pressed={!!s.kept}
                      onPressedChange={() => keep(s)}
                      aria-label={`${t.keep} ${s.at}`}
                    >
                      <BookmarkIcon className={s.kept ? "fill-[#d99a1c] text-[#d99a1c]" : ""} />
                      <span className="max-sm:hidden">{t.keep}</span>
                    </Toggle>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </main>
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
