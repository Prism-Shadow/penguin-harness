// A chat with an Agent inside an app: several conversations, answers shown while they are written.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  HeadingIcon,
  LightbulbIcon,
  MailIcon,
  PlusIcon,
  ScissorsIcon,
  Trash2Icon,
} from "lucide-react";
import {
  AppTitleRow,
  Bubble,
  BubbleContent,
  Button,
  CopyButton,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  GlideHighlight,
  ItemButton,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Markdown,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  PageFrame,
  PromptInput,
  PromptInputDock,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  Skeleton,
  Spinner,
  Status,
  StatusIcon,
  toast,
  useIsMobile,
  useKitLocale,
  type KindColor,
  type KitLocale,
} from "@prismshadow/penguin-kit";

type State = "starting" | "running" | "done" | "failed" | "stopped";
type Turn = { id: string; ask: string; answer: string; state: State };
type Chat = {
  id: string;
  title: string;
  sessionId: string | null;
  turns: Turn[];
  unread: boolean;
};

const en = {
  app: "Writing help",
  chats: "Chats",
  add: "New chat",
  question: "What would you like to write?",
  hint: "Paste a text, or say what you need",
  writing: "Writing…",
  unread: "New answer",
  failed: "No answer came. Your question is kept.",
  stopped: "Stopped. What was written is kept.",
  again: "Try again",
  remove: (title: string) => `Delete “${title}”`,
  removed: "The chat was deleted",
  undo: "Undo",
  notSent: "The question wasn't sent. Try again.",
  notSaved: "That didn't work. Try again.",
  offline: "No connection, trying again",
  loadFailed: "The chats couldn't be loaded",
  ideas: {
    shorten: {
      name: "Shorten a text",
      ask: "Shorten this to one sentence: “The meeting that we had planned for Thursday can't take place because the room is being painted, so we will meet on Friday at the same time instead.”",
    },
    reply: {
      name: "Answer a letter",
      ask: "Write a friendly answer that says no to an invitation to speak at a school in May, and offers a date in autumn.",
    },
    title: {
      name: "Find a title",
      ask: "Give me five short titles for an article about growing tomatoes on a balcony.",
    },
    explain: {
      name: "Say it simply",
      ask: "Explain in three sentences a ten-year-old understands why the sea has tides.",
    },
  },
};
/** Every word of the page, in both languages: one that is missing in either is an error. */
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    app: "写作助手",
    chats: "对话",
    add: "新建对话",
    question: "想写点什么？",
    hint: "粘贴一段文字，或说说你的需要",
    writing: "正在写…",
    unread: "有新回答",
    failed: "没有收到回答，你的问题已保留。",
    stopped: "已停止，写好的部分已保留。",
    again: "重试",
    remove: (title) => `删除“${title}”`,
    removed: "对话已删除",
    undo: "撤销",
    notSent: "问题没有发出，请重试。",
    notSaved: "操作没有成功，请重试。",
    offline: "连接已断开，正在重试",
    loadFailed: "对话加载失败",
    ideas: {
      shorten: {
        name: "缩短一段文字",
        ask: "把这段话缩成一句：“原定周四的会议因为会议室正在粉刷而无法举行，所以我们改到周五的同一时间开会。”",
      },
      reply: {
        name: "回一封信",
        ask: "写一封友好的回信，婉拒五月去学校演讲的邀请，并提议改在秋天。",
      },
      title: {
        name: "起个标题",
        ask: "为一篇讲在阳台种番茄的文章起五个简短的标题。",
      },
      explain: {
        name: "说得简单些",
        ask: "用三句话向十岁的孩子解释为什么海水会涨潮和退潮。",
      },
    },
  },
};
const useText = () => TEXT[useKitLocale()];
/** What people come to ask, each with a color of its own. */
const IDEAS = [
  { id: "shorten", icon: ScissorsIcon, color: "blue" },
  { id: "reply", icon: MailIcon, color: "teal" },
  { id: "title", icon: HeadingIcon, color: "violet" },
  { id: "explain", icon: LightbulbIcon, color: "pink" },
] satisfies { id: keyof typeof en.ideas; icon: typeof MailIcon; color: KindColor }[];

/** Asks the handler; an answer that is no success comes back as an error. */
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

/** The part of the app's page SDK that is used here: it is served beside the page. */
type Said = { type: string; role?: string; event_type?: string; text?: string };
type PageSdk = {
  abortSession(sessionId: string): Promise<boolean>;
  followSession(
    sessionId: string,
    options: { tailLimit: number },
  ): {
    on(name: "event", hear: (event: { record: { origin?: unknown; payload: Said } }) => void): void;
    on(name: "reset", hear: () => void): void;
    close(): void;
  };
};
const SDK_URL: string = "../sdk/workbench.js";
/** null in an older app: then an answer shows once it is whole. */
const sdk: Promise<PageSdk | null> = import(SDK_URL).catch(() => null);

const isBusy = (chat?: Chat) => ["starting", "running"].includes(chat?.turns.at(-1)?.state ?? "");

/** What the Agent has written so far of the answer that is on its way in the open chat. */
function useLive(sessionId: string | null, isRunning: boolean, ended: () => void) {
  const [live, setLive] = useState("");
  useEffect(() => {
    if (!sessionId || !isRunning) return;
    let isOver = false;
    let stop = () => {};
    void sdk.then((page) => {
      if (isOver || !page) return;
      const reader = page.followSession(sessionId, { tailLimit: 1 });
      stop = () => reader.close();
      let text = "";
      reader.on("event", ({ record: { origin, payload } }) => {
        if (origin) return; // Another Agent that works for this one.
        if (payload.type === "request_begin") text = "";
        if (payload.type === "partial_text" && payload.role === "assistant" && payload.text)
          setLive((text = payload.event_type === "start" ? payload.text : text + payload.text));
        if (payload.type === "task_end") ended();
      });
      reader.on("reset", () => setLive((text = "")));
    });
    return () => {
      isOver = true;
      stop();
      setLive("");
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, isRunning]);
  return live;
}

function App() {
  const t = useText();
  const isPhone = useIsMobile();
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [openId, setOpenId] = useState("");
  const [listOpen, setListOpen] = useState(false);
  // What is typed in each chat, kept while another one is open. "" is the new one.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const setDraft = (id: string, text: string) => setDrafts((now) => ({ ...now, [id]: text }));

  const load = () =>
    ask<{ chats: Chat[] }>("GET", "/chats").then(
      (said) => (setChats(said.chats), setFailed(false)),
      () => setFailed(true),
    );
  const chat = chats?.find((each) => each.id === openId);
  const isRunning = chat?.turns.at(-1)?.state === "running";
  const live = useLive(chat?.sessionId ?? null, isRunning, load);

  useEffect(() => void load(), []);
  // Asks again while an answer is on its way, or while the server is away.
  const isWaiting = chats?.some(isBusy) || (chats !== null && failed);
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), 2000);
    return () => clearInterval(timer);
  }, [isWaiting]);
  // An answer in the open chat is seen.
  useEffect(() => {
    if (chat?.unread) void ask("PUT", `/chats/${chat.id}`, { unread: false }).then(load, () => {});
  }, [chat?.id, chat?.unread]);

  /** The question stands in its chat at once; one that isn't sent goes back into the box. */
  async function send(text: string) {
    const before = chats;
    const id = chat?.id ?? crypto.randomUUID();
    const turn: Turn = { id: crypto.randomUUID(), ask: text, answer: "", state: "starting" };
    const old = chat ?? { id, title: text, sessionId: null, turns: [], unread: false };
    setChats((now) => [
      { ...old, turns: [...old.turns, turn] },
      ...now!.filter((each) => each.id !== id),
    ]);
    setDraft(openId, "");
    setOpenId(id);
    try {
      await ask("POST", `/chats/${id}/turns`, { id: turn.id, text });
      await load();
    } catch {
      toast.error(t.notSent);
      setChats(before);
      setOpenId(openId);
      setDraft(openId, text);
    }
  }
  const act = (what: Promise<unknown>) => what.then(load).catch(() => void toast.error(t.notSaved));
  async function stop(to: Chat) {
    // Written down first: the end of the Agent's work would else be taken for a failure.
    await ask("POST", `/chats/${to.id}/stop`, { text: live });
    await (await sdk)?.abortSession(to.sessionId!);
  }
  const again = (to: Chat) => act(ask("POST", `/chats/${to.id}/retry`));
  async function remove(gone: Chat) {
    await act(ask("PUT", `/chats/${gone.id}`, { removed: true }));
    if (gone.id === openId) setOpenId("");
    const id = toast(t.removed, {
      duration: 10_000,
      action: {
        label: t.undo,
        onClick: () => (toast.close(id), act(ask("PUT", `/chats/${gone.id}`, { removed: false }))),
      },
    });
  }

  if (chats === null)
    return failed ? (
      <Page title={t.app}>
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

  const open = (id: string) => (setOpenId(id), setListOpen(false));
  const list = <ChatList chats={chats} openId={openId} open={open} remove={remove} />;
  const composer = (
    <Composer
      key={openId}
      text={drafts[openId] ?? ""}
      setText={(text) => setDraft(openId, text)}
      send={(text) => void send(text)}
      isBusy={isBusy(chat)}
      stop={isRunning ? () => void act(stop(chat!)) : undefined}
    />
  );
  return (
    <Page
      title={t.app}
      status={failed ? t.offline : ""}
      buttons={
        isPhone && chats.length > 0
          ? [{ id: "chats", label: t.chats, onPress: () => setListOpen(true) }]
          : []
      }
      disabled={listOpen}
    >
      <div className="flex min-h-0 flex-1">
        {isPhone ? (
          <Sheet open={listOpen} onOpenChange={setListOpen}>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>{t.chats}</SheetTitle>
              </SheetHeader>
              <SheetBody>{list}</SheetBody>
            </SheetContent>
          </Sheet>
        ) : (
          <nav aria-label={t.chats} className="w-64 shrink-0 overflow-y-auto border-r p-3">
            {list}
          </nav>
        )}
        <main className="flex min-w-0 flex-1 flex-col" data-prompt-input-room>
          {chat ? (
            <>
              <Thread key={chat.id} chat={chat} live={live} again={() => void again(chat)} />
              <PromptInputDock className="mx-auto w-full max-w-3xl px-4">
                {composer}
              </PromptInputDock>
            </>
          ) : (
            <Home
              suggest={(text) => {
                // What somebody has begun to write stays; another suggestion gives way.
                const now = (drafts[""] ?? "").trim();
                const isOurs = Object.values(t.ideas).some((idea) => idea.ask === now);
                setDraft("", now && !isOurs ? `${now}\n\n${text}` : text);
              }}
            >
              {composer}
            </Home>
          )}
        </main>
      </div>
    </Page>
  );
}

/** Where a new chat begins: the box to write in, and examples that fill it. */
function Home({ suggest, children }: { suggest: (text: string) => void; children: ReactNode }) {
  const t = useText();
  const box = useRef<HTMLDivElement>(null);
  return (
    <PageFrame contentClassName="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-6">
      <h2 className="text-center text-2xl font-medium text-balance">{t.question}</h2>
      <div ref={box}>{children}</div>
      <GlideHighlight render={<ItemGroup />}>
        {IDEAS.map(({ id, icon: Icon, color }) => (
          <ItemButton
            key={id}
            size="sm"
            onClick={() => {
              suggest(t.ideas[id].ask);
              box.current?.querySelector("textarea")?.focus();
            }}
          >
            <ItemMedia color={color}>
              <Icon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{t.ideas[id].name}</ItemTitle>
              <ItemDescription className="line-clamp-1">{t.ideas[id].ask}</ItemDescription>
            </ItemContent>
          </ItemButton>
        ))}
      </GlideHighlight>
    </PageFrame>
  );
}

function ChatList(props: {
  chats: Chat[];
  openId: string;
  open: (id: string) => void;
  remove: (chat: Chat) => Promise<void>;
}) {
  const t = useText();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton isActive={props.openId === ""} onClick={() => props.open("")}>
          <PlusIcon />
          <span>{t.add}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      {props.chats.map((chat) => (
        <SidebarMenuItem key={chat.id}>
          <SidebarMenuButton
            isActive={chat.id === props.openId}
            aria-current={chat.id === props.openId}
            onClick={() => props.open(chat.id)}
          >
            <span className="min-w-0 flex-1 truncate">{chat.title}</span>
            {isBusy(chat) ? (
              <Status status="running">
                <StatusIcon />
                <span className="sr-only">{t.writing}</span>
              </Status>
            ) : chat.turns.at(-1)!.state === "failed" ? (
              <Status status="error">
                <StatusIcon />
                <span className="sr-only">{t.failed}</span>
              </Status>
            ) : chat.unread ? (
              <Status status="success">
                <StatusIcon />
                <span className="sr-only">{t.unread}</span>
              </Status>
            ) : null}
          </SidebarMenuButton>
          <SidebarMenuAction
            showOnHover
            aria-label={t.remove(chat.title)}
            onClick={() => void props.remove(chat)}
          >
            <Trash2Icon />
          </SidebarMenuAction>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  );
}

/** The questions and answers of one chat. It follows an answer while the reader is at its end. */
function Thread({ chat, live, again }: { chat: Chat; live: string; again: () => void }) {
  const t = useText();
  const last = chat.turns.at(-1);
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6 px-4 py-6">
            {chat.turns.flatMap((turn) => {
              const isOpen = turn === last && isBusy(chat);
              const text = isOpen ? live : turn.answer;
              return [
                <MessageScrollerItem key={turn.id} scrollAnchor>
                  <Message align="end">
                    <MessageContent>
                      <Bubble align="end" variant="muted">
                        <BubbleContent className="whitespace-pre-wrap">{turn.ask}</BubbleContent>
                      </Bubble>
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>,
                <MessageScrollerItem key={`${turn.id}-answer`}>
                  <Message>
                    <MessageContent>
                      {text ? <Markdown size="sm">{text}</Markdown> : null}
                      {isOpen && !text ? (
                        <Marker role="status">
                          <MarkerIcon>
                            <Spinner />
                          </MarkerIcon>
                          <MarkerContent>{t.writing}</MarkerContent>
                        </Marker>
                      ) : null}
                      {turn.state === "failed" || turn.state === "stopped" ? (
                        <div className="flex flex-wrap items-center gap-3">
                          <Status status={turn.state === "failed" ? "error" : "stopped"}>
                            {t[turn.state]}
                          </Status>
                          {turn === last ? (
                            <Button variant="outline" size="sm" onClick={again}>
                              {t.again}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                      {turn.state === "done" ? (
                        <CopyButton value={turn.answer} className="-ms-2 self-start" />
                      ) : null}
                    </MessageContent>
                  </Message>
                </MessageScrollerItem>,
              ];
            })}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

/** The box to write in. Enter sends; while an answer is written its button, or Escape, stops it. */
function Composer(props: {
  text: string;
  setText: (text: string) => void;
  send: (text: string) => void;
  isBusy: boolean;
  /** There once the Agent is at work. */
  stop?: () => void;
}) {
  const t = useText();
  return (
    <PromptInput
      variant="raised"
      inline
      onSubmit={({ text }) => props.send(text.trim())}
      onKeyDown={(event) => event.key === "Escape" && props.stop?.()}
    >
      <PromptInputTextarea
        autoFocus
        hints={[t.hint]}
        value={props.text}
        onChange={(event) => props.setText(event.target.value)}
      />
      <PromptInputFooter>
        <PromptInputTools />
        <PromptInputSubmit
          status={props.stop ? "streaming" : props.isBusy ? "submitted" : "ready"}
          onStop={props.stop}
        />
      </PromptInputFooter>
    </PromptInput>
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
  const t = useText();
  return (
    <Page title={t.app}>
      <PageFrame contentClassName="mx-auto flex min-h-full max-w-2xl flex-col justify-center">
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-6 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          <Skeleton className="h-12 w-full" />
          {[1, 2, 3, 4].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      </PageFrame>
    </Page>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
