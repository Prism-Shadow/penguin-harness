// Work for an Agent: ask, see that it works, stop it, read the answer, try again.
// Take it where the app hands a question or a text to an Agent and keeps what comes back.
// Copy it with cp, and its handler part ask-agent-handler.ts too, then change the copies.
// This one goes into a `PageFrame`, which gives it its margin.
// Replace what a job asks for and TEXT; delete `Example`. More on it: reference/agent-work.md,
// kit/flows/background-tasks.md.
import { useEffect } from "react";
import { BotIcon, CircleAlertIcon, RotateCwIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, ClampedText, ClampedTextContent, ClampedTextTrigger, CopyButton,
  ElapsedTime, Empty, EmptyHeader, EmptyMedia, EmptyTitle, Markdown, PromptInput, PromptInputFooter, PromptInputSubmit,
  PromptInputTextarea, PromptInputTools, Skeleton, Status, toast, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

type Job = {
  id: string;
  question: string;
  status: "running" | "completed" | "failed";
  /** When the last try began, in milliseconds: beside a job, and what a running one counts from. */
  startedAt: number;
  sessionId?: string;
  text?: string;
};

const en = {
  ask: "What should be looked up or written?",
  running: "Working",
  stop: "Stop",
  failed: "Not finished",
  retry: "Try again",
  empty: "No answers yet",
  loadFailed: "The answers couldn’t be loaded",
  notSent: "The question wasn’t sent. Try again.",
  notStopped: "It couldn’t be stopped. Try again.",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    ask: "需要查什么，或者写什么？",
    running: "处理中",
    stop: "停止",
    failed: "没有完成",
    retry: "重试",
    empty: "还没有回答",
    loadFailed: "回答加载失败",
    notSent: "问题没有发出，请重试。",
    notStopped: "没有停下来，请重试。",
  },
};

/** Stops an Agent's turn: the page's own SDK does it. */
export async function stopSession(sessionId: string) {
  const sdk = "../sdk/workbench.js";
  await (await import(sdk)).abortSession(sessionId);
}

type Props = {
  /** The newest first; `null` while they load. */
  jobs: Job[] | null;
  failed?: boolean;
  /** Asks for `jobs` again. Called every few seconds while one is running. */
  refresh: () => Promise<unknown>;
  /** Both start a turn, and throw when that fails. */
  ask: (question: string) => Promise<unknown>;
  retry: (id: string) => Promise<unknown>;
  stop?: (sessionId: string) => Promise<unknown>;
};

export function Answers({ jobs, failed, refresh, ask, retry, stop = stopSession }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const when = (at: number) =>
    new Date(at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const running = jobs?.some((job) => job.status === "running") ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [running, refresh]);

  /** Does something with a job, and shows how it stands after. */
  const act = (does: () => Promise<unknown>, otherwise: string) =>
    does()
      .then(refresh)
      .catch(() => toast.add({ title: otherwise }));

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
      <PromptInput
        variant="raised"
        onSubmit={async ({ text }) => {
          if (!text.trim()) return false;
          try {
            await ask(text.trim());
            await refresh();
          } catch {
            toast.add({ title: t.notSent });
            // What was written stays.
            return false;
          }
        }}
      >
        <PromptInputTextarea placeholder={t.ask} />
        <PromptInputFooter>
          <PromptInputTools />
          <PromptInputSubmit />
        </PromptInputFooter>
      </PromptInput>

      {failed && !jobs ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{t.loadFailed}</AlertTitle>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              {t.retry}
            </Button>
          </AlertAction>
        </Alert>
      ) : !jobs ? (
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-4 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : jobs.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon" color="violet">
              <BotIcon />
            </EmptyMedia>
            <EmptyTitle>{t.empty}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col gap-12">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-col gap-3">
              {/* The question is the heading of its answer. */}
              <ClampedText lines={3} className="text-2xl leading-snug">
                <ClampedTextContent className="font-serif font-semibold">
                  {job.question}
                </ClampedTextContent>
                <ClampedTextTrigger />
              </ClampedText>
              {job.status === "completed" ? (
                <>
                  <Markdown>{job.text ?? ""}</Markdown>
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CopyButton value={job.text ?? ""} />
                    {when(job.startedAt)}
                  </div>
                </>
              ) : (
                <div className="flex min-h-8 flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <Status status={job.status === "running" ? "running" : "error"}>
                    {job.status === "running" ? t.running : t.failed}
                  </Status>
                  {job.status === "failed" ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void act(() => retry(job.id), t.notSent)}
                    >
                      <RotateCwIcon />
                      {t.retry}
                    </Button>
                  ) : (
                    <>
                      <ElapsedTime startTime={job.startedAt} running />
                      {job.sessionId ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void act(() => stop(job.sessionId!), t.notStopped)}
                        >
                          {t.stop}
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Example data. Your page gets its jobs from the handler: `refresh` is a GET, `ask` a POST.
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  const jobs: Job[] = [
    {
      id: "3",
      question: zh ? "把会议记录整理成待办事项" : "Turn the meeting notes into a list of tasks",
      status: "running",
      startedAt: Date.now() - 42_000,
      sessionId: "example",
    },
    {
      id: "2",
      question: zh ? "比较三种包装纸的价格" : "Compare the prices of three kinds of wrapping paper",
      status: "completed",
      startedAt: Date.now() - 5_400_000,
      text: zh
        ? "牛皮纸最便宜，礼品纸贵一倍。\n\n| 种类 | 每米 |\n| --- | --- |\n| 牛皮纸 | $0.40 |\n| 再生纸 | $0.55 |\n| 礼品纸 | $0.80 |"
        : "Brown paper costs least; gift wrap is twice as much.\n\n| Kind | Per meter |\n| --- | --- |\n| Brown paper | $0.40 |\n| Recycled | $0.55 |\n| Gift wrap | $0.80 |",
    },
    {
      id: "1",
      question: zh ? "写一段开放日的介绍" : "Write a short text about the open day",
      status: "failed",
      startedAt: Date.now() - 90_000_000,
    },
  ];
  const nothing = async () => {};
  return (
    <Answers
      jobs={jobs}
      refresh={nothing}
      ask={nothing}
      retry={nothing}
      stop={nothing}
      {...props}
    />
  );
}
