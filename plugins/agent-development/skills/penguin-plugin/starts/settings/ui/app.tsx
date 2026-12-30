// An app with settings of its own: a day of work in rounds, and the settings that shape it.
import {
  Fragment,
  useEffect,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  CalendarDaysIcon,
  CoffeeIcon,
  ListIcon,
  PencilLineIcon,
  RepeatIcon,
  SunriseIcon,
  TimerIcon,
} from "lucide-react";
import {
  AppTitleRow,
  Button,
  DatePicker,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FieldError,
  Input,
  InsetGroup,
  InsetGroupContent,
  InsetGroupFooter,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemSeparator,
  ItemTitle,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  PageFrame,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Stat,
  StatDescription,
  StatLabel,
  StatValue,
  Switch,
  ToggleGroup,
  ToggleGroupItem,
  UsageBar,
  toast,
  useFormDraft,
  useGuardedClose,
  useIsMobile,
  useKitLocale,
  type KindColor,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type Settings = {
  goal: string;
  start: string;
  focus: number | null;
  rounds: number | null;
  rest: number;
  showBreaks: boolean;
  days: number[];
};
/** What is typed is saved with a button; everything else is saved as it is chosen. */
type Typed = Pick<Settings, "goal" | "start" | "focus" | "rounds">;
const typedOf = ({ goal, start, focus, rounds }: Settings): Typed => ({
  goal,
  start,
  focus,
  rounds,
});

const en = {
  plan: "Focus plan",
  settings: "Settings",
  back: "Back to the plan",
  today: "Today",
  summary: (rounds: number, time: string) =>
    `${rounds === 1 ? "1 round" : `${rounds} rounds`}, ${time} of focus`,
  time: (hours: number, minutes: number) =>
    [hours && `${hours} h`, minutes && `${minutes} min`].filter(Boolean).join(" "),
  course: "The day's course",
  noDays: "No day of the week is chosen",
  chooseDays: "Choose days",
  focus: "Focus",
  rest: "Break",
  goal: "What for",
  goalExample: "Finish the report",
  start: "Start",
  length: "Minutes a round",
  rounds: "Rounds a day",
  breaks: "Length of a break",
  none: "None",
  showBreaks: "Show breaks",
  days: "Days",
  save: "Save",
  saving: "Saving…",
  saved: "Saved",
  undo: "Undo",
  reset: "Reset settings",
  wasReset: "The settings were reset",
  notSaved: "The setting wasn't saved. Try again.",
  loadFailed: "The plan couldn't be loaded",
  again: "Try again",
  // What the handler refuses, by the code it answers with.
  refused: {
    start: "Enter a time.",
    focus: "Enter 5 to 120 minutes.",
    rounds: "Enter 1 to 20 rounds.",
    late: "The day would end after midnight. Start earlier, or take shorter or fewer rounds.",
  },
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    plan: "专注计划",
    settings: "设置",
    back: "返回计划",
    today: "今天",
    summary: (rounds, time) => `${rounds} 轮，共专注 ${time}`,
    time: (hours, minutes) =>
      [hours && `${hours} 小时`, minutes && `${minutes} 分钟`].filter(Boolean).join(" "),
    course: "一天的安排",
    noDays: "一周里还没有选择任何一天",
    chooseDays: "选择日期",
    focus: "专注",
    rest: "休息",
    goal: "专注于",
    goalExample: "写完报告",
    start: "开始时间",
    length: "每轮分钟数",
    rounds: "每天轮数",
    breaks: "休息时长",
    none: "无",
    showBreaks: "显示休息",
    days: "星期",
    save: "保存",
    saving: "正在保存…",
    saved: "已保存",
    undo: "撤销",
    reset: "重置设置",
    wasReset: "设置已重置",
    notSaved: "设置没有保存，请重试。",
    loadFailed: "计划加载失败",
    again: "重试",
    refused: {
      start: "请填写时间。",
      focus: "请填写 5 到 120 分钟。",
      rounds: "请填写 1 到 20 轮。",
      late: "这一天会在午夜之后结束。请提早开始，或减少时长或轮数。",
    },
  },
};

/** The page's words, times and days, in the language chosen in the app. */
function useText() {
  const locale = useKitLocale();
  const t = TEXT[locale];
  return {
    t,
    clock: (minutes: number) =>
      new Date(2026, 0, 1, 0, minutes).toLocaleTimeString(locale, { timeStyle: "short" }),
    time: (minutes: number) => t.time(Math.floor(minutes / 60), minutes % 60),
    // 4 January 2026 is a Sunday, day 0.
    day: (day: number, weekday: "long" | "short" | "narrow") =>
      new Date(2026, 0, 4 + day).toLocaleDateString(locale, { weekday }),
  };
}

/** Asks the handler. No `settings` in the answer: it failed, and `errors` says what was refused. */
async function ask(method: string, body?: Partial<Settings>) {
  try {
    const answer = await fetch("../api/settings", {
      method,
      headers: { "content-type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return (await answer.json()) as { settings?: Settings; errors?: string[] };
  } catch {
    return {};
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The settings of `now` that differ from `before`. */
const changed = <T extends object>(now: T, before: T) =>
  Object.fromEntries(
    Object.entries(now).filter(([key, value]) => !same(value, before[key as keyof T])),
  ) as Partial<T>;

/** What a stretch of the day is, with one color for it in the plan and in the settings. */
const KINDS = {
  focus: { color: "blue", icon: TimerIcon },
  rest: { color: "teal", icon: CoffeeIcon },
} satisfies Record<string, { color: KindColor; icon: typeof TimerIcon }>;
type Stretch = { kind: keyof typeof KINDS; from: number; to: number };

/** The day from its first round to its last, in minutes after midnight. */
function courseOf({ start, focus, rounds, rest }: Settings): Stretch[] {
  const [hours = 0, minutes = 0] = start.split(":").map(Number);
  let at = hours * 60 + minutes;
  const add = (kind: Stretch["kind"], length: number) => ({ kind, from: at, to: (at += length) });
  return Array.from({ length: rounds! }, () => [add("focus", focus!), add("rest", rest)])
    .flat()
    .slice(0, -1) // After the last round there is no break.
    .filter(({ from, to }) => to > from);
}

function App() {
  const { t } = useText();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const load = async () => {
    const { settings: now } = await ask("GET");
    if (now) setSettings(now);
    setFailed(!now);
  };
  useEffect(() => void load(), []);

  if (settings === null)
    return failed ? (
      <Page title={t.plan}>
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{t.loadFailed}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void load()}>{t.again}</Button>
          </EmptyContent>
        </Empty>
      </Page>
    ) : (
      <Waiting />
    );
  return open ? (
    <SettingsPage
      settings={settings}
      show={(part) => setSettings((now) => ({ ...now!, ...part }))}
      load={load}
      close={() => setOpen(false)}
    />
  ) : (
    <Plan settings={settings} openSettings={() => setOpen(true)} />
  );
}

/** The settings at work: the next day that is chosen, from its first round to its last. */
function Plan({ settings, openSettings }: { settings: Settings; openSettings: () => void }) {
  const { t, clock: at, time, day } = useText();
  const course = courseOf(settings);
  const shown = course.filter(({ kind }) => settings.showBreaks || kind === "focus");
  const today = new Date().getDay();
  const next = [0, 1, 2, 3, 4, 5, 6]
    .map((ahead) => (today + ahead) % 7)
    .find((each) => settings.days.includes(each));
  const button = { id: "settings", label: t.settings, onPress: openSettings };

  if (next === undefined)
    return (
      <Page title={t.plan} buttons={[button]}>
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDaysIcon />
            </EmptyMedia>
            <EmptyTitle>{t.noDays}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={openSettings}>{t.chooseDays}</Button>
          </EmptyContent>
        </Empty>
      </Page>
    );
  return (
    <Page title={t.plan} buttons={[button]}>
      <PageFrame>
        <Stat size="lg">
          <StatLabel>{next === today ? t.today : day(next, "long")}</StatLabel>
          <StatValue>
            <span>{at(course[0]!.from)} –</span>
            <span>{at(course.at(-1)!.to)}</span>
          </StatValue>
          <StatDescription>
            {t.summary(settings.rounds!, time(settings.rounds! * settings.focus!))}
          </StatDescription>
        </Stat>
        <UsageBar
          label={t.course}
          items={course.map(({ kind, from, to }) => ({
            key: String(from),
            label: `${at(from)} ${t[kind]}`,
            value: to - from,
            display: time(to - from),
            color: KINDS[kind].color,
          }))}
        />
        <ItemGroup flush>
          {shown.map(({ kind, from, to }, i) => {
            const { color, icon: Icon } = KINDS[kind];
            return (
              <Fragment key={from}>
                {i > 0 ? <ItemSeparator /> : null}
                <Item size="sm">
                  <ItemMedia color={color}>
                    <Icon />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>{(kind === "focus" && settings.goal) || t[kind]}</ItemTitle>
                  </ItemContent>
                  <ItemContent className="items-end">
                    <span className="tabular-nums">{`${at(from)} – ${at(to)}`}</span>
                  </ItemContent>
                </Item>
              </Fragment>
            );
          })}
        </ItemGroup>
      </PageFrame>
    </Page>
  );
}

function SettingsPage(props: {
  settings: Settings;
  show: (part: Partial<Settings>) => void;
  load: () => Promise<void>;
  close: () => void;
}) {
  const { settings, show } = props;
  const { t, time, day } = useText();
  const isPhone = useIsMobile();
  const form = useFormDraft(typedOf(settings));
  const { draft } = form;
  const [wrong, setWrong] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // Asks first when something typed would be lost.
  const leave = useGuardedClose(props.close, form.scope, { locked: busy });
  const type = (part: Partial<Typed>) => (form.patch(part), setWrong([]), setSaved(false));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await form.save(async (typed) => {
      const { settings: now, errors = [] } = await ask("PUT", changed(typed, form.baseline));
      setWrong(errors);
      setSaved(now !== undefined);
      if (now) show(typedOf(now));
      else if (errors.length === 0) toast.error(t.notSaved);
      else document.getElementById(errors[0] === "late" ? "start" : errors[0]!)?.focus();
      return now ? typedOf(now) : null;
    });
    setBusy(false);
  }

  /** A choice shows at once; one that can't be saved goes back. */
  async function choose(part: Partial<Settings>) {
    show(part);
    const { settings: now, errors = [] } = await ask("PUT", part);
    setSaved(now !== undefined);
    if (now) return;
    toast.error(errors.includes("late") ? t.refused.late : t.notSaved);
    await props.load();
  }

  async function reset() {
    const { settings: first } = await ask("DELETE");
    if (!first) return void toast.error(t.notSaved);
    show(first);
    const id = toast(t.wasReset, {
      duration: 10_000,
      action: {
        label: t.undo,
        onClick: () => (toast.close(id), void choose(changed(settings, first))),
      },
    });
  }

  const lengths = [0, 5, 10, 15, 30].map((value) => ({
    value,
    label: value === 0 ? t.none : time(value),
  }));
  return (
    <Page
      title={t.settings}
      status={saved ? t.saved : ""}
      back={{ id: "back", label: t.back, onPress: leave }}
    >
      <PageFrame>
        <form noValidate onSubmit={(event) => void save(event)}>
          <InsetGroup>
            <InsetGroupLabel>{t.focus}</InsetGroupLabel>
            <InsetGroupContent>
              <Row id="goal" icon={<PencilLineIcon />} color="blue" title={t.goal}>
                <div className="w-full sm:w-80">
                  <Input
                    id="goal"
                    placeholder={t.goalExample}
                    value={draft.goal}
                    onChange={(event) => type({ goal: event.target.value })}
                  />
                </div>
              </Row>
              <Row
                id="start"
                icon={<SunriseIcon />}
                color="blue"
                title={t.start}
                error={
                  wrong.includes("late")
                    ? t.refused.late
                    : wrong.includes("start") && t.refused.start
                }
              >
                <DatePicker
                  id="start"
                  mode="time"
                  clearable={false}
                  aria-invalid={wrong.includes("start") || wrong.includes("late")}
                  value={draft.start}
                  onValueChange={(start) => type({ start })}
                />
              </Row>
              <Row
                id="focus"
                icon={<TimerIcon />}
                color="blue"
                title={t.length}
                error={wrong.includes("focus") && t.refused.focus}
              >
                <Count
                  id="focus"
                  step={5}
                  isWrong={wrong.includes("focus")}
                  value={draft.focus}
                  onChange={(focus) => type({ focus })}
                />
              </Row>
              <Row
                id="rounds"
                icon={<RepeatIcon />}
                color="blue"
                title={t.rounds}
                error={wrong.includes("rounds") && t.refused.rounds}
              >
                <Count
                  id="rounds"
                  step={1}
                  isWrong={wrong.includes("rounds")}
                  value={draft.rounds}
                  onChange={(rounds) => type({ rounds })}
                />
              </Row>
              <InsetGroupFooter open={form.dirty}>
                <Button variant="outline" size="sm" disabled={busy} onClick={form.reset}>
                  {t.undo}
                </Button>
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? t.saving : t.save}
                </Button>
              </InsetGroupFooter>
            </InsetGroupContent>
          </InsetGroup>
        </form>

        <InsetGroup>
          <InsetGroupLabel>{t.rest}</InsetGroupLabel>
          <InsetGroupContent>
            <Row beside id="rest" icon={<CoffeeIcon />} color="teal" title={t.breaks}>
              <Select
                items={lengths}
                value={settings.rest}
                onValueChange={(rest) => rest !== null && void choose({ rest })}
              >
                <SelectTrigger id="rest" variant="plain">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {lengths.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Row>
            <Row id="showBreaks" icon={<ListIcon />} color="teal" title={t.showBreaks}>
              <Switch
                id="showBreaks"
                checked={settings.showBreaks}
                onCheckedChange={(showBreaks) => void choose({ showBreaks })}
              />
            </Row>
          </InsetGroupContent>
        </InsetGroup>

        <InsetGroup>
          <InsetGroupContent>
            <Row icon={<CalendarDaysIcon />} color="pink" title={t.days}>
              <ToggleGroup
                multiple
                size="sm"
                spacing={1}
                aria-label={t.days}
                className="flex-wrap"
                value={settings.days.map(String)}
                onValueChange={(days) => void choose({ days: days.map(Number) })}
              >
                {[1, 2, 3, 4, 5, 6, 0].map((each) => (
                  <ToggleGroupItem key={each} value={String(each)} aria-label={day(each, "long")}>
                    {day(each, isPhone ? "narrow" : "short")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
          </InsetGroupContent>
        </InsetGroup>

        <Button variant="outline" className="self-start" onClick={() => void reset()}>
          {t.reset}
        </Button>
      </PageFrame>
    </Page>
  );
}

/** One setting: its icon and name, what is wrong with it, and its control at the end. */
function Row(props: {
  /** The control's id, so that the name is its label. */
  id?: string;
  icon: ReactNode;
  color: KindColor;
  title: string;
  error?: string | false;
  /** The control is short: it stays at the row's end on a phone. */
  beside?: boolean;
  children: ReactNode;
}) {
  return (
    <Item>
      <ItemMedia color={props.color}>{props.icon}</ItemMedia>
      <ItemContent>
        <ItemTitle>
          <label htmlFor={props.id}>{props.title}</label>
        </ItemTitle>
        {props.error ? <FieldError>{props.error}</FieldError> : null}
      </ItemContent>
      <ItemActions beside={props.beside}>{props.children}</ItemActions>
    </Item>
  );
}

/** A whole number. The handler knows what is too much or too little. */
function Count(props: {
  id: string;
  step: number;
  isWrong: boolean;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <NumberInput min={0} step={props.step} value={props.value} onValueChange={props.onChange}>
      <NumberInputGroup>
        <NumberInputDecrement />
        <NumberInputInput id={props.id} aria-invalid={props.isWrong} />
        <NumberInputIncrement />
      </NumberInputGroup>
    </NumberInput>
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
    <Page title={t.plan}>
      <PageFrame>
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          <Skeleton className="h-16 w-64" />
          {[1, 2, 3, 4].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      </PageFrame>
    </Page>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
