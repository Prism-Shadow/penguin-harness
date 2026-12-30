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
  useIsMobile,
} from "@prismshadow/penguin-kit";
import { CircleStopIcon, ImageIcon, ImageOffIcon, UnplugIcon } from "lucide-react";
import * as api from "./api.js";
import type { Job, Outcome, Picture, Ratio, Setup } from "./api.js";
import { BRIEF_FORM, BriefBox, SetupNotice } from "./brief-box.js";
import type { Draft, Sent } from "./brief-box.js";
import { Past } from "./past.js";
import { Stage } from "./stage.js";
import { S, lang } from "./strings.js";

/** From here on the history stands beside the picture from the start. */
const WIDE = 900;

const ratioOf = (ratio: Ratio) => {
  const [width, height] = ratio.split(":").map(Number) as [number, number];
  return width / height;
};

/** The key of the brief that is not sent yet, beside the ids of the sent ones. */
const NEW = "";
/**
 * What is open in the message box, by its key; `turn` changes with each opening. What a person wrote
 * over a brief, or in a new one, is its draft: it is there again when they come back to it.
 */
type Box = { key: string; turn: number; drafts: Readonly<Record<string, Draft>> };
const NOTHING: Draft = { prompt: "", ratio: "1:1", files: null, added: [], taken: [] };
const draftOf = ({ key, drafts }: Box, job: Job | null): Draft =>
  drafts[key] ?? (job ? { ...NOTHING, prompt: job.prompt, ratio: job.ratio } : NOTHING);

function App() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [jobs, setJobs] = useState<Job[] | null>(null);
  /** What was made before can't be read. Writing and sending go on. */
  const [unreadable, setUnreadable] = useState(false);
  const [box, setBox] = useState<Box>({ key: NEW, turn: 0, drafts: {} });
  const [outcomes, setOutcomes] = useState<Record<string, Outcome | "unreadable">>({});
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const [stopping, setStopping] = useState<string | null>(null);
  // On a narrow page (below `md`) the history has no room beside the picture and takes its place.
  // Only a press does that: a window made narrower goes on showing the picture.
  const narrow = useIsMobile();
  const [beside, setBeside] = useState(() => window.innerWidth >= WIDE);
  const [instead, setInstead] = useState(false);
  if (!narrow && instead) setInstead(false);
  const past = narrow ? instead : beside;
  const main = useRef<HTMLElement>(null);

  const list = jobs ?? [];
  const job = list.find((j) => j.id === box.key) ?? null;
  const draft = draftOf(box, job);
  const outcome = job ? outcomes[job.id] : undefined;
  const ready = setup?.state === "ready" ? setup : null;

  const write = () =>
    requestAnimationFrame(() => {
      const area = main.current?.querySelector("textarea");
      area?.focus();
      area?.setSelectionRange(area.value.length, area.value.length);
    });
  // Into the brief the change was made in, also when another is opened in the same moment.
  const change = (changed: (draft: Draft) => Partial<Draft>) =>
    setBox((now) => {
      const before = draftOf({ ...now, key: box.key }, job);
      return {
        ...now,
        drafts: { ...now.drafts, [box.key]: { ...before, ...changed(before) } },
      };
    });
  const choose = useCallback((next: Job | null) => {
    setBox((now) => ({ ...now, key: next?.id ?? NEW, turn: now.turn + 1 }));
    setInstead(false);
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
  const readJobs = useCallback(async () => {
    try {
      const read = await api.readJobs();
      setJobs(read);
      setUnreadable(false);
      return read;
    } catch (error) {
      console.error(error);
      setJobs((all) => all ?? []);
      setUnreadable(true);
      return [];
    }
  }, []);
  // Only as the page opens: later the box may hold somebody's words.
  useEffect(() => {
    void readJobs().then(([newest]) => newest && choose(newest));
  }, [readJobs, choose]);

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
    const from = box.key;
    if ((await refreshSetup()).state !== "ready") throw new api.Told(S.noModel);
    const encoded = await Promise.all(files.map(api.encode));
    const sent = files.map((file) => [file.name, file.size, file.lastModified]);
    const brief = JSON.stringify([prompt, ratio, sent]);
    if (resend.current?.brief !== brief) resend.current = { brief, id: crypto.randomUUID() };
    const started = await api.startJob({
      id: resend.current.id,
      prompt,
      ratio,
      lang,
      ...(encoded.length ? { references: encoded } : {}),
    });
    resend.current = null;
    setOutcomes((all) => ({
      ...all,
      [started.id]: { pictures: [], working: true, stopped: false, reason: "" },
    }));
    setJobs((all) => [started, ...(all ?? []).filter((j) => j.id !== started.id)]);
    // The box stays as it is, now with the brief that was sent, unless another was opened meanwhile.
    setBox((now) => {
      const { [from]: sent, ...drafts } = now.drafts;
      if (now.key !== from) return { ...now, drafts };
      return {
        ...now,
        key: started.id,
        drafts: { ...drafts, ...(sent && { [started.id]: sent }) },
      };
    });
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
    change(({ taken }) => ({ taken: [...taken, { url: picture.url }] }));
    write();
  };

  // One brief is the page itself: a history begins with the second.
  const hasPast = list.length > 1 || unreadable;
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
                  hint: past ? S.hideHistory : S.showHistory,
                  onPress: () => (narrow ? setInstead : setBeside)((shown) => !shown),
                },
              ]
            : []),
        ]}
      />
      <div className="flex min-h-0 flex-1">{page}</div>
    </div>
  );

  if (setup === null || jobs === null) return titled(null);

  const openModels = () => void api.openModels().catch(api.say);
  const unset =
    setup.state === "no-model"
      ? { text: S.noModel, label: S.chooseModel, go: openModels }
      : setup.state === "disabled"
        ? { text: S.disabled, label: S.openPlugins, go: api.openPlugins }
        : setup.state === "unavailable"
          ? { text: S.unavailable, label: S.retry, go: () => void refreshSetup() }
          : null;
  if (unset && list.length === 0 && !unreadable)
    return titled(
      <Middle icon={<ImageIcon />} title={unset.text}>
        <Button onClick={unset.go}>{unset.label}</Button>
      </Middle>,
    );

  const working = typeof outcome === "object" && outcome.working;
  const pictures = typeof outcome === "object" ? outcome.pictures : [];
  const messageBox = (
    <div className="flex w-full max-w-3xl shrink-0 flex-col gap-2">
      {unset && <SetupNotice {...unset} />}
      <BriefBox
        key={box.turn}
        draft={draft}
        onChange={change}
        given={(job?.references ?? []).map(({ name }) => api.referenceUrl(job!, name))}
        original={job}
        model={ready?.model ?? null}
        takesReferences={ready?.takesReferences !== false}
        working={working && stopping !== box.key}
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
          <Empty className="mt-auto flex-none">
            <EmptyHeader>
              <EmptyTitle>{S.ask}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : outcome === undefined ? (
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
              <Button variant="outline" type="submit" form={BRIEF_FORM}>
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
            since={job.created}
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
        {/* One place for both layouts: the box keeps its text, its files and the caret as a brief is sent. */}
        {messageBox}
        {!job && (
          // Away while the box holds words of the person's own, which an idea would write over.
          <Suggestions
            className={`mb-auto max-w-full flex-wrap justify-center pt-2 ${
              draft.prompt === "" || S.ideas.some(({ prompt }) => prompt === draft.prompt)
                ? ""
                : "invisible"
            }`}
          >
            {S.ideas.map(({ name, prompt }) => (
              <Suggestion
                key={name}
                suggestion={prompt}
                onClick={() => {
                  change(() => ({ prompt }));
                  write();
                }}
              >
                {name}
              </Suggestion>
            ))}
          </Suggestions>
        )}
      </main>
      {past && hasPast && (
        <nav aria-label={S.history} className="w-full shrink-0 overflow-y-auto p-3 md:w-64 md:ps-0">
          {unreadable && (
            <Middle icon={<UnplugIcon />} title={S.historyUnreadable}>
              <Button variant="outline" onClick={() => void readJobs()}>
                {S.retry}
              </Button>
            </Middle>
          )}
          <Past
            jobs={list}
            current={box.key}
            thumbs={thumbs}
            drawing={({ id }) => {
              const known = outcomes[id];
              return typeof known === "object" && known.working;
            }}
            onOpen={choose}
            onSeen={(seen) => {
              if (seen.id === box.key || thumbs[seen.id] !== undefined) return;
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
