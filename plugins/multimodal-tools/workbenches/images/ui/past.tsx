/** The briefs of before, newest first: each its small picture, its words and its time. */
import { useEffect, useRef } from "react";
import {
  Image,
  ItemContent,
  ItemDescription,
  ItemTitle,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Spinner,
} from "@prismshadow/penguin-kit";
import { ImageOffIcon } from "lucide-react";
import type { Job } from "./api.js";
import { S, lang } from "./strings.js";

/** When a brief was written: the time today, the day before that. */
function when(created: string): string {
  const at = new Date(created);
  const today = at.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(
    lang === "zh" ? "zh-CN" : "en",
    today
      ? { hour: lang === "zh" ? "2-digit" : "numeric", minute: "2-digit" }
      : { month: "short", day: "numeric" },
  ).format(at);
}

export function Past({
  jobs,
  current,
  thumbs,
  drawing,
  onOpen,
  onSeen,
}: {
  jobs: readonly Job[];
  /** The id of the open brief, if one is. */
  current: string;
  /** By brief: its first picture, null where there is none, nothing while it is not known. */
  thumbs: Readonly<Record<string, string | null>>;
  /** Whether a brief is being drawn, as far as it is known. */
  drawing: (job: Job) => boolean;
  onOpen: (job: Job) => void;
  /** A row comes into view for the first time: only then its picture is asked for. */
  onSeen: (job: Job) => void;
}) {
  return (
    <SidebarMenu>
      {jobs.map((job) => (
        <Row
          key={job.id}
          job={job}
          active={job.id === current}
          src={thumbs[job.id]}
          drawing={drawing(job)}
          onOpen={() => onOpen(job)}
          onSeen={() => onSeen(job)}
        />
      ))}
    </SidebarMenu>
  );
}

function Row({
  job,
  active,
  src,
  drawing,
  onOpen,
  onSeen,
}: {
  job: Job;
  active: boolean;
  src: string | null | undefined;
  drawing: boolean;
  onOpen: () => void;
  onSeen: () => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  const seen = useRef(onSeen);
  useEffect(() => {
    seen.current = onSeen;
  });
  useEffect(() => {
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        watch.disconnect();
        seen.current();
      },
      { rootMargin: "200px" },
    );
    watch.observe(row.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <SidebarMenuItem ref={row}>
      <SidebarMenuButton
        size="lg"
        isActive={active}
        aria-current={active || undefined}
        onClick={onOpen}
      >
        <span className="flex size-8 shrink-0 items-center justify-center">
          {src === null ? (
            <ImageOffIcon />
          ) : drawing && !src ? (
            <Spinner aria-label={S.running} />
          ) : (
            <Image src={src} alt="" className="size-8" loading="lazy" />
          )}
        </span>
        <ItemContent>
          <ItemTitle>{job.prompt}</ItemTitle>
          <ItemDescription>
            {src === null ? when(job.created) + " · " + S.noImage : when(job.created)}
          </ItemDescription>
        </ItemContent>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
