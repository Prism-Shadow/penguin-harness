// Work in stages: cards that move from column to column, with labels in color.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { SquareKanbanIcon } from "lucide-react";
import {
  AppTitleRow,
  Badge,
  Board,
  BoardCard,
  BoardCardFact,
  BoardCardFooter,
  BoardCardMeta,
  BoardCardTitle,
  BoardColumn,
  BoardColumnContent,
  BoardColumnCount,
  BoardColumnHeader,
  BoardColumnTitle,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  PageFrame,
  PageFrameBleed,
  SearchInput,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Suggestion,
  Suggestions,
  TagInput,
  kindColorsOf,
  toast,
  useDrag,
  useFormDraft,
  useGuardedClose,
  useKitLocale,
  type KitLocale,
} from "@prismshadow/penguin-kit";

const STAGES = ["todo", "doing", "done"] as const;
type Stage = (typeof STAGES)[number];
type Card = {
  id: string;
  title: string;
  due: string;
  labels: string[];
  stage: Stage;
  /** When it came into its column: the newest stands first. */
  since: number;
};
/** `labels` are all that were ever used, the oldest first: a label keeps its color by its place. */
type Tasks = { cards: Card[]; labels: string[] };

const NEW: Card = { id: "", title: "", due: "", labels: [], stage: "todo", since: 0 };

const en = {
  tasks: "Tasks",
  stages: { todo: "To do", doing: "In progress", done: "Done" },
  open: (count: number) => `${count} open`,
  search: "Search tasks",
  label: "Label",
  allLabels: "All labels",
  add: "New task",
  edit: "Edit task",
  show: "Open",
  moveTo: "Move to",
  remove: "Delete",
  removed: (title: string) => `Deleted “${title}”`,
  undo: "Undo",
  cancel: "Cancel",
  save: "Save",
  saving: "Saving…",
  empty: "No tasks yet",
  emptyHint: "Add one, then drag it from column to column as the work goes on.",
  noMatch: "No task matches",
  showAll: "Show all",
  loadFailed: "The tasks couldn't be loaded",
  again: "Try again",
  notSaved: "The task wasn't saved. Try again.",
  notRemoved: "The task wasn't deleted. Try again.",
  title: "Task",
  stage: "Column",
  labels: "Labels",
  due: "Due",
  // What the handler refuses, by the code it answers with.
  refused: { title: "Say what is to be done." },
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    tasks: "任务",
    stages: { todo: "待办", doing: "进行中", done: "已完成" },
    open: (count) => `${count} 个未完成`,
    search: "搜索任务",
    label: "标签",
    allLabels: "全部标签",
    add: "新建任务",
    edit: "编辑任务",
    show: "打开",
    moveTo: "移到",
    remove: "删除",
    removed: (title) => `已删除“${title}”`,
    undo: "撤销",
    cancel: "取消",
    save: "保存",
    saving: "正在保存…",
    empty: "还没有任务",
    emptyHint: "先新建一个，再随着进度把它拖到下一列。",
    noMatch: "没有符合条件的任务",
    showAll: "显示全部",
    loadFailed: "任务加载失败",
    again: "重试",
    notSaved: "任务没有保存，请重试。",
    notRemoved: "任务没有删除，请重试。",
    title: "任务",
    stage: "所在列",
    labels: "标签",
    due: "到期日",
    refused: { title: "请填写要做的事。" },
  },
};

/** The page's words and days, in the language chosen in the app. */
function useText() {
  const locale = useKitLocale();
  return {
    t: TEXT[locale],
    day: (day: string) =>
      new Date(`${day}T00:00`).toLocaleDateString(locale, { month: "short", day: "numeric" }),
  };
}

/** Asks the handler; what it refuses comes back as an error that carries its code. */
async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const answer = await fetch(`../api${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const said = await answer.json().catch(() => ({}));
  if (!answer.ok) throw new Error(said.error ?? String(answer.status));
  return said as T;
}

const cardOf = (id: string) => document.querySelector<HTMLElement>(`[data-card="${id}"]`);
const stageAt = (target: Element | null) =>
  target?.closest<HTMLElement>("[data-stage]")?.dataset.stage as Stage | undefined;
/** Today as YYYY-MM-DD, where the reader is. */
const today = () => new Date().toLocaleDateString("sv");

function App() {
  const { t, day } = useText();
  const [tasks, setTasks] = useState<Tasks | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [label, setLabel] = useState("");
  const [draft, setDraft] = useState<Card | null>(null);
  const [menuOf, setMenuOf] = useState<Card | null>(null);
  const [carried, setCarried] = useState<Card | null>(null);
  const [over, setOver] = useState<Stage | undefined>();
  // A card that changes its column is drawn anew there: the keyboard goes with it.
  const focusNext = useRef("");
  useLayoutEffect(() => {
    if (focusNext.current) cardOf(focusNext.current)?.focus();
    focusNext.current = "";
  });

  const load = () =>
    ask<Tasks>("GET", "/cards").then(
      (now) => (setTasks(now), setFailed(false)),
      () => setFailed(true),
    );
  useEffect(() => {
    void load();
    // Another window may have changed the cards meanwhile.
    const again = () => void load();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, []);

  /** `was` is the card as this window knew it: the handler changes only what was edited. */
  async function save(card: Card, was?: Card) {
    if (card.id) await ask("PUT", `/cards/${card.id}`, { ...card, was });
    else await ask("POST", "/cards", card);
    await load();
  }
  /** The card stands in its new column at once; one that can't be saved goes back. */
  function move(card: Card, stage: Stage | undefined) {
    if (!stage || stage === card.stage) return;
    const moved = { ...card, stage, since: Date.now() };
    setTasks((now) => ({
      ...now!,
      cards: now!.cards.map((each) => (each.id === card.id ? moved : each)),
    }));
    save(moved, card).catch(() => (toast.error(t.notSaved), void load()));
  }
  async function remove(card: Card) {
    setDraft(null);
    try {
      await ask("DELETE", `/cards/${card.id}`);
      await load();
      const id = toast(t.removed(card.title), {
        duration: 10_000,
        action: {
          label: t.undo,
          onClick: () => (toast.close(id), save(card).catch(() => toast.error(t.notSaved))),
        },
      });
    } catch {
      toast.error(t.notRemoved);
    }
  }

  const cards = tasks?.cards ?? [];
  const drag = useDrag<Card>({
    touch: true,
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>("[data-card]");
      const item = cards.find((card) => card.id === element?.dataset.card);
      return element && item ? { element, item } : null;
    },
    onStart: ({ item }) => setCarried(item),
    onMove: ({ target }) => setOver(stageAt(target)),
    onDrop: ({ item, target }) => {
      move(item, stageAt(target));
      return () => cardOf(item.id);
    },
    onEnd: () => (setCarried(null), setOver(undefined)),
  });

  if (tasks === null)
    return failed ? (
      <Page title={t.tasks}>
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

  const colors = kindColorsOf(tasks.labels);
  const badge = (each: string) => (
    <Badge key={each} color={colors.get(each)}>
      {each}
    </Badge>
  );
  const shown = cards
    .filter(
      (card) =>
        (!label || card.labels.includes(label)) &&
        card.title.toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => b.since - a.since);

  /** Alt with ← or → moves the card, ⌫ deletes it; Enter opens it, as a click does. */
  function press(event: KeyboardEvent<HTMLElement>, card: Card) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (step && event.altKey) {
      event.preventDefault();
      focusNext.current = card.id;
      move(card, STAGES[STAGES.indexOf(card.stage) + step]);
    } else if (event.key === "Backspace" || event.key === "Delete") {
      const { nextElementSibling, previousElementSibling } = event.currentTarget;
      ((nextElementSibling ?? previousElementSibling) as HTMLElement | null)?.focus();
      void remove(card);
    }
  }

  return (
    <Page
      title={t.tasks}
      status={cards.length > 0 ? t.open(cards.filter((card) => card.stage !== "done").length) : ""}
      buttons={[{ id: "add", label: t.add, primary: true, onPress: () => setDraft(NEW) }]}
      disabled={draft !== null}
    >
      {cards.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <SquareKanbanIcon />
            </EmptyMedia>
            <EmptyTitle>{t.empty}</EmptyTitle>
            <EmptyDescription>{t.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <PageFrame width="full" contentClassName="flex h-full flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:w-60">
              <SearchInput placeholder={t.search} value={query} onValueChange={setQuery} />
            </div>
            {tasks.labels.length > 0 ? (
              <Select value={label} onValueChange={(value) => setLabel(value ?? "")}>
                <SelectTrigger aria-label={t.label}>
                  <SelectValue>{label ? badge(label) : t.allLabels}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="">{t.allLabels}</SelectItem>
                  {tasks.labels.map((each) => (
                    <SelectItem key={each} value={each}>
                      {badge(each)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>
          {shown.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{t.noMatch}</EmptyTitle>
              </EmptyHeader>
              <EmptyContent>
                <Button variant="outline" onClick={() => (setQuery(""), setLabel(""))}>
                  {t.showAll}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <PageFrameBleed
              ref={drag.areaRef}
              {...drag.props}
              aria-label={t.tasks}
              className="min-h-0 flex-1"
            >
              <ContextMenu>
                <ContextMenuTrigger
                  render={<Board />}
                  // One menu for the board, about the card it was asked on.
                  onContextMenuCapture={(event) => {
                    const at = (event.target as Element).closest<HTMLElement>("[data-card]");
                    const card = cards.find((each) => each.id === at?.dataset.card);
                    if (card && !carried) setMenuOf(card);
                    else event.stopPropagation();
                  }}
                >
                  {STAGES.map((stage) => {
                    const here = shown.filter((card) => card.stage === stage);
                    const can = carried && carried.stage !== stage;
                    return (
                      <BoardColumn
                        key={stage}
                        data-stage={stage}
                        aria-label={t.stages[stage]}
                        empty={here.length === 0}
                        drop={can ? (over === stage ? "over" : "can") : undefined}
                      >
                        <BoardColumnHeader>
                          <BoardColumnTitle>{t.stages[stage]}</BoardColumnTitle>
                          <BoardColumnCount>{here.length}</BoardColumnCount>
                        </BoardColumnHeader>
                        {here.length > 0 ? (
                          <BoardColumnContent>
                            {here.map((card) => (
                              <BoardCard
                                key={card.id}
                                data-card={card.id}
                                aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Delete"
                                onClick={() => setDraft(card)}
                                onKeyDown={(event) => press(event, card)}
                              >
                                <BoardCardTitle className="line-clamp-3">
                                  {card.title}
                                </BoardCardTitle>
                                {card.labels.length > 0 || card.due ? (
                                  <BoardCardFooter>
                                    <span className="flex min-w-0 flex-wrap gap-1">
                                      {card.labels.map(badge)}
                                    </span>
                                    {card.due ? (
                                      <BoardCardMeta>
                                        <BoardCardFact
                                          urgent={card.stage !== "done" && card.due < today()}
                                        >
                                          {day(card.due)}
                                        </BoardCardFact>
                                      </BoardCardMeta>
                                    ) : null}
                                  </BoardCardFooter>
                                ) : null}
                              </BoardCard>
                            ))}
                          </BoardColumnContent>
                        ) : null}
                      </BoardColumn>
                    );
                  })}
                </ContextMenuTrigger>
                {menuOf ? (
                  <ContextMenuContent>
                    <ContextMenuItem hotkey="o" onClick={() => setDraft(menuOf)}>
                      {t.show}
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuGroup>
                      <ContextMenuLabel>{t.moveTo}</ContextMenuLabel>
                      {STAGES.map((stage, i) => (
                        <ContextMenuItem
                          key={stage}
                          hotkey={String(i + 1)}
                          disabled={stage === menuOf.stage}
                          onClick={() => {
                            focusNext.current = menuOf.id;
                            move(menuOf, stage);
                          }}
                        >
                          {t.stages[stage]}
                        </ContextMenuItem>
                      ))}
                    </ContextMenuGroup>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant="destructive"
                      hotkey="backspace"
                      onClick={() => void remove(menuOf)}
                    >
                      {t.remove}
                    </ContextMenuItem>
                  </ContextMenuContent>
                ) : null}
              </ContextMenu>
            </PageFrameBleed>
          )}
        </PageFrame>
      )}
      {draft ? (
        <CardForm
          start={draft}
          labels={tasks.labels}
          save={(card) => save(card, draft)}
          remove={() => void remove(draft)}
          close={() => setDraft(null)}
        />
      ) : null}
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
    <Page title={t.tasks}>
      <PageFrame width="full">
        <div
          aria-busy="true"
          className="flex animate-in gap-3 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          {STAGES.map((stage) => (
            <Skeleton key={stage} className="h-64 max-w-88 flex-1" />
          ))}
        </div>
      </PageFrame>
    </Page>
  );
}

/** The form for a new card and for a change. Pressing Save says what is missing. */
function CardForm(props: {
  start: Card;
  labels: string[];
  save: (card: Card) => Promise<void>;
  remove: () => void;
  close: () => void;
}) {
  const { t } = useText();
  const { draft, patch, scope } = useFormDraft(props.start);
  const [pressed, setPressed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState("");
  const title = useRef<HTMLInputElement>(null);
  /** Nothing is taken while it saves: the form closes then, and would lose it. */
  const set = (part: Partial<Card>) => {
    if (!busy) patch(part);
  };
  // Asks first when something typed would be lost.
  const leave = useGuardedClose(props.close, scope, { locked: busy });
  const noTitle = pressed && !draft.title.trim();
  const others = props.labels.filter((label) => !draft.labels.includes(label));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPressed(true);
    if (!draft.title.trim()) return title.current?.focus();
    setBusy(true);
    try {
      const moved = draft.stage !== props.start.stage;
      await props.save(moved ? { ...draft, since: Date.now() } : draft);
      props.close();
    } catch {
      setRefusal(t.notSaved);
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{draft.id ? t.edit : t.add}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <form id="card" noValidate onSubmit={(event) => void submit(event)}>
            <FieldGroup>
              <Field data-invalid={noTitle || undefined}>
                <FieldLabel htmlFor="title">{t.title}</FieldLabel>
                <Input
                  id="title"
                  ref={title}
                  value={draft.title}
                  onChange={(event) => set({ title: event.target.value })}
                  aria-invalid={noTitle}
                />
                {noTitle ? <FieldError>{t.refused.title}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel id="stage">{t.stage}</FieldLabel>
                <Segmented
                  aria-labelledby="stage"
                  value={draft.stage}
                  onValueChange={(stage) => set({ stage: stage as Stage })}
                >
                  {STAGES.map((stage) => (
                    <SegmentedItem key={stage} value={stage}>
                      {t.stages[stage]}
                    </SegmentedItem>
                  ))}
                </Segmented>
              </Field>
              <Field>
                <FieldLabel htmlFor="labels" optional>
                  {t.labels}
                </FieldLabel>
                <TagInput
                  id="labels"
                  value={draft.labels}
                  onValueChange={(labels) => set({ labels })}
                />
                {others.length > 0 ? (
                  <Suggestions>
                    {others.map((label) => (
                      <Suggestion
                        key={label}
                        suggestion={label}
                        onClick={() => set({ labels: [...draft.labels, label] })}
                      />
                    ))}
                  </Suggestions>
                ) : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="due" optional>
                  {t.due}
                </FieldLabel>
                <DatePicker id="due" value={draft.due} onValueChange={(due) => set({ due })} />
              </Field>
              {refusal ? <FieldError>{refusal}</FieldError> : null}
            </FieldGroup>
          </form>
        </DialogBody>
        <DialogFooter>
          {draft.id ? (
            <Button variant="ghost" className="sm:me-auto" onClick={props.remove} disabled={busy}>
              {t.remove}
            </Button>
          ) : null}
          <Button variant="outline" onClick={leave} disabled={busy}>
            {t.cancel}
          </Button>
          <Button type="submit" form="card" disabled={busy}>
            {busy ? t.saving : t.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
