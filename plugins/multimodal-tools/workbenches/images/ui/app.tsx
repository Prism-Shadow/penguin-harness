/**
 * Image Studio: the picture is the page, and what it should show is written in the message box
 * under it. A brief keeps its picture: opening one from the history puts its words, its ratio and
 * its reference images back in the box, to change and draw anew.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  AppTitleRow,
  Button,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Suggestion,
  Suggestions,
} from "@prismshadow/penguin-kit";
import { CircleStopIcon, ImageIcon, ImageOffIcon, UnplugIcon } from "lucide-react";
import * as api from "./api.js";
import type { Job, Outcome, Picture, Ratio, Setup } from "./api.js";
import { BriefBox, SetupNotice } from "./brief-box.js";
import type { Draft, Sent } from "./brief-box.js";
import { Past } from "./past.js";
import { Stage } from "./stage.js";
import { S, lang } from "./strings.js";

/** Narrower than this the history has no room beside the picture and takes its place. */
const NARROW = 720;
/** From here on the history stands beside the picture from the start. */
const WIDE = 900;

const ratioOf = (ratio: Ratio) => {
  const [width, height] = ratio.split(":").map(Number) as [number, number];
  return width / height;
};
const referencesOf = (job: Job) =>
  (job.references ?? []).map(({ name }) => api.referenceUrl(job, name));

/** What the message box holds, and a number that changes with each brief that is opened in it. */
type Open = Draft & { turn: number; references: readonly string[]; goingOn: boolean };
const blank = (turn: number): Open => ({
  turn,
  prompt: "",
  ratio: "1:1",
  references: [],
  goingOn: false,
});
const reopened = (turn: number, job: Job): Open => ({
  turn,
  prompt: job.prompt,
  ratio: job.ratio,
  references: referencesOf(job),
  goingOn: false,
});

function App() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [jobs, setJobs] = useState<Job[] | "unreadable" | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(() => blank(0));
  const [outcomes, setOutcomes] = useState<Record<string, Outcome | "unreadable">>({});
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [stopping, setStopping] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [past, setPast] = useState(() => window.innerWidth >= WIDE);
  const main = useRef<HTMLElement>(null);

  const list = Array.isArray(jobs) ? jobs : [];
  const job = list.find((j) => j.id === current) ?? null;
  const outcome = job ? outcomes[job.id] : undefined;
  const ready = setup?.state === "ready" ? setup : null;

  const write = () => requestAnimationFrame(() => main.current?.querySelector("textarea")?.focus());
  const choose = useCallback((next: Job | null) => {
    setCurrent(next?.id ?? null);
    setOpen(({ turn }) => (next ? reopened(turn + 1, next) : blank(turn + 1)));
    if (window.innerWidth <= NARROW) setPast(false);
  }, []);

  const refreshSetup = useCallback(async () => {
    const next = await api.readSetup();
    setSetup(next);
    return next;
  }, []);
  useEffect(() => {
    void refreshSetup();
    const again = () => void refreshSetup();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [refreshSetup]);
  const readJobs = useCallback(() => {
    api.readJobs().then(
      (read) => {
        setJobs(read);
        if (read[0]) choose(read[0]);
      },
      (error: unknown) => {
        console.error(error);
        setJobs("unreadable");
      },
    );
  }, [choose]);
  useEffect(readJobs, [readJobs]);

  // The open brief is read until it is done, and again by itself when it could not be read.
  useEffect(() => {
    if (!job) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const read = async () => {
      let wait = 0;
      try {
        const next = await api.readOutcome(job);
        if (over) return;
        setOutcomes((all) => ({ ...all, [job.id]: next }));
        const first = next.pictures[0]?.url;
        if (first || !next.working) setThumbs((all) => ({ ...all, [job.id]: first ?? null }));
        if (next.working) wait = 1400;
      } catch (error) {
        console.error(error);
        if (over) return;
        setOutcomes((all) => (all[job.id] ? all : { ...all, [job.id]: "unreadable" }));
        wait = 4000;
      }
      if (wait) timer = setTimeout(() => void read(), wait);
    };
    void read();
    return () => {
      over = true;
      clearTimeout(timer);
    };
    // The brief's id is all that matters here: its words never change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.id]);

  // The same brief sent again after a failed request keeps its id, and is one brief.
  const resend = useRef<{ brief: string; id: string } | null>(null);
  const send = async ({ prompt, ratio, files }: Sent) => {
    if ((await refreshSetup()).state !== "ready") throw new api.Told(S.noModel);
    const references = await Promise.all(files.map(api.encode));
    const brief = JSON.stringify([prompt, ratio, files.map((f) => [f.name, f.size])]);
    if (resend.current?.brief !== brief) resend.current = { brief, id: crypto.randomUUID() };
    const started = await api.startJob({
      id: resend.current.id,
      prompt,
      ratio,
      lang,
      ...(references.length ? { references } : {}),
    });
    resend.current = null;
    setOutcomes((all) => ({
      ...all,
      [started.id]: { pictures: [], working: true, stopped: false, reason: "" },
    }));
    setJobs((all) => [
      started,
      ...(Array.isArray(all) ? all : []).filter((j) => j.id !== started.id),
    ]);
    choose(started);
  };
  const retry = async ({ prompt, ratio, ...again }: Job) => {
    setRetrying(true);
    try {
      const files = await Promise.all(referencesOf({ prompt, ratio, ...again }).map(api.readFile));
      await send({ prompt, ratio, files });
    } catch (error) {
      api.say(error);
    } finally {
      setRetrying(false);
    }
  };
  const stop = async (stopped: Job) => {
    setStopping(stopped.id);
    try {
      await api.stopJob(stopped);
      const next = await api.readOutcome(stopped);
      setOutcomes((all) => ({ ...all, [stopped.id]: next }));
    } catch (error) {
      api.say(error);
    } finally {
      setStopping(null);
    }
  };
  const goOn = (picture: Picture) => {
    setOpen(({ turn, ratio }) => ({
      turn: turn + 1,
      prompt: "",
      ratio,
      references: [picture.url],
      goingOn: true,
    }));
    write();
  };

  // One brief is the page itself: a history begins with the second.
  const hasPast = list.length > 1;
  const titled = (page: ReactNode) => (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={S.title}
        buttons={[
          ...(list.length > 0
            ? [
                {
                  id: "new",
                  label: S.new,
                  onPress: () => {
                    choose(null);
                    write();
                  },
                },
              ]
            : []),
          ...(hasPast
            ? [
                {
                  id: "history",
                  label: S.history,
                  icon: "panel" as const,
                  pressed: past,
                  onPress: () => setPast((shown) => !shown),
                },
              ]
            : []),
        ]}
      />
      <div className="flex min-h-0 flex-1">{page}</div>
    </div>
  );

  if (setup === null || jobs === null) return titled(null);
  if (jobs === "unreadable")
    return titled(
      <Middle icon={<UnplugIcon />} title={S.historyUnreadable}>
        <Button
          variant="outline"
          onClick={() => {
            setJobs(null);
            readJobs();
          }}
        >
          {S.retry}
        </Button>
      </Middle>,
    );

  const openModels = () => void api.openModels().catch(api.say);
  const unset =
    setup.state === "no-model"
      ? { text: S.noModel, label: S.chooseModel, go: openModels }
      : setup.state === "disabled"
        ? { text: S.disabled, label: S.openPlugins, go: api.openPlugins }
        : setup.state === "unavailable"
          ? { text: S.unavailable, label: S.retry, go: () => void refreshSetup() }
          : null;
  if (unset && list.length === 0)
    return titled(
      <Middle icon={<ImageIcon />} title={unset.text}>
        <Button onClick={unset.go}>{unset.label}</Button>
      </Middle>,
    );

  const working = typeof outcome === "object" && outcome.working;
  const pictures = typeof outcome === "object" ? outcome.pictures : [];
  const box = (
    <div className="flex w-full max-w-3xl shrink-0 flex-col gap-2">
      {unset && <SetupNotice {...unset} />}
      <BriefBox
        key={open.turn}
        draft={open}
        onDraft={(draft) => setOpen((now) => ({ ...now, ...draft }))}
        references={open.references}
        original={job && !open.goingOn ? job : null}
        placeholder={open.goingOn ? S.change : S.placeholder}
        model={ready?.model ?? null}
        takesReferences={ready?.takesReferences !== false}
        working={working && stopping !== current}
        onSend={send}
        onStop={() => job && void stop(job)}
        onModel={openModels}
      />
    </div>
  );

  return titled(
    <>
      <main
        ref={main}
        className={`min-w-0 flex-1 flex-col items-center gap-2 overflow-y-auto p-3 md:px-6 md:py-4 ${
          past && hasPast ? "hidden md:flex" : "flex"
        }`}
      >
        {!job ? (
          <div className="my-auto flex w-full flex-col items-center gap-4">
            <Empty className="flex-none">
              <EmptyHeader>
                <EmptyTitle>{S.ask}</EmptyTitle>
              </EmptyHeader>
            </Empty>
            {box}
            <Suggestions className="max-w-full flex-wrap justify-center">
              {S.ideas.map(({ name, prompt }) => (
                <Suggestion
                  key={name}
                  suggestion={prompt}
                  onClick={() => {
                    setOpen((now) => ({ ...now, prompt }));
                    write();
                  }}
                >
                  {name}
                </Suggestion>
              ))}
            </Suggestions>
          </div>
        ) : (
          <>
            {outcome === undefined ? (
              <div className="flex-1" />
            ) : outcome === "unreadable" ? (
              <Middle icon={<UnplugIcon />} title={S.retrieval} description={S.retrievalText} />
            ) : pictures.length === 0 && !working ? (
              <Middle
                icon={outcome.stopped ? <CircleStopIcon /> : <ImageOffIcon />}
                title={outcome.stopped ? S.cancelled : S.failed}
                description={outcome.stopped ? "" : outcome.reason}
              >
                {ready && (
                  <Button variant="outline" disabled={retrying} onClick={() => void retry(job)}>
                    {S.retry}
                  </Button>
                )}
              </Middle>
            ) : (
              <Stage
                key={job.id}
                pictures={pictures}
                ratio={ratioOf(job.ratio)}
                alt={job.prompt}
                waiting={
                  !working
                    ? null
                    : stopping === job.id
                      ? S.stopping
                      : pictures.length > 0
                        ? S.more
                        : S.running
                }
                onGoOn={ready?.takesReferences ? goOn : null}
              />
            )}
            {box}
          </>
        )}
      </main>
      {past && hasPast && (
        <nav aria-label={S.history} className="w-full shrink-0 overflow-y-auto p-3 md:w-64 md:ps-0">
          <Past
            jobs={list}
            current={current}
            thumbs={thumbs}
            drawing={({ id }) => {
              const known = outcomes[id];
              return typeof known === "object" && known.working;
            }}
            onOpen={choose}
            onSeen={(seen) => {
              if (seen.id === current || thumbs[seen.id] !== undefined) return;
              api.readFirstPicture(seen).then(
                (src) => setThumbs((all) => ({ ...all, [seen.id]: src })),
                (error: unknown) => console.error(error),
              );
            }}
          />
        </nav>
      )}
    </>,
  );
}

/** One fact in the middle of the room, and at most one way on. */
function Middle({
  icon,
  title,
  description = "",
  children,
}: {
  icon: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {description !== "" && <EmptyDescription>{description}</EmptyDescription>}
      </EmptyHeader>
      {children && <EmptyContent>{children}</EmptyContent>}
    </Empty>
  );
}

document.documentElement.lang = lang;
document.title = S.title;
createRoot(document.getElementById("root")!).render(<App />);
