// Taking in files, by choosing or dropping them: how far each one is, and what to do with a failed one.
// Take it for plans, pictures, documents that the app keeps or gives to an Agent.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `ACCEPT`, `MOST`, what a stored file shows and TEXT; delete `Example`. In the handler the
// bytes arrive as `req.bytes` (reference/host.md), and files belong into `dataDir` (reference/data.md).
import { useRef, useState } from "react";
import { CircleAlertIcon, RotateCwIcon, XIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, FileIcon, FileUpload, FileUploadDropzone, Item,
  ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle, Progress, Skeleton,
  toast, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

const ACCEPT = "image/*,.pdf,.csv,.xlsx,.docx";
/** The largest file, in bytes. The server takes 50 MB at most. */
const MOST = 20 * 1024 * 1024;

type Stored = { id: string; name: string; size: number; at: string };
/** A file on its way. `done` goes from 0 to 1; `failed` until somebody tries `again` or drops it. */
// prettier-ignore
type Sending = { id: string; file: File; done: number; failed: boolean; again?: boolean; stop: AbortController };

const en = {
  sending: (share: string, size: string) => `${share} of ${size}`,
  notSent: "Not uploaded: the connection broke off",
  retry: (name: string) => `Try again: ${name}`,
  drop: (name: string) => `Remove: ${name}`,
  refused: {
    type: (name: string) => `“${name}” is a kind of file that can’t be used here`,
    size: (name: string) => `“${name}” is larger than 20 MB`,
    count: (name: string) => `“${name}” is one file too many`,
  },
  loadFailed: "The files couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    sending: (share, size) => `${size}，已上传 ${share}`,
    notSent: "没有上传：连接中断",
    retry: (name) => `重试：${name}`,
    drop: (name) => `移除：${name}`,
    refused: {
      type: (name) => `这里不能使用“${name}”这种文件`,
      size: (name) => `“${name}”超过 20 MB`,
      count: (name) => `“${name}”超出了文件数量`,
    },
    loadFailed: "文件加载失败",
    again: "重试",
  },
};

type Send = (file: File, told: (done: number) => void, stop: AbortSignal) => Promise<unknown>;

/** Sends one file to the handler. An XMLHttpRequest, because `fetch` doesn't say how far it is. */
export const sendFile: Send = (file, told, stop) =>
  new Promise((done, fail) => {
    const request = new XMLHttpRequest();
    request.open("POST", `../api/files?name=${encodeURIComponent(file.name)}`);
    // Always bytes: a JSON file sent under its own type would arrive parsed.
    request.setRequestHeader("content-type", "application/octet-stream");
    request.upload.onprogress = (event) => told(event.loaded / event.total);
    request.onload = () => (request.status < 300 ? done(null) : fail(new Error("refused")));
    request.onerror = () => fail(new Error("offline"));
    stop.addEventListener("abort", () => request.abort());
    request.send(file);
  });

type Props = {
  /** What is stored already, the newest first; `null` while it loads. */
  files: Stored[] | null;
  failed?: boolean;
  /** Asks for `files` again: after an upload, and after a load that failed. */
  refresh: () => Promise<unknown>;
  send?: Send;
};

export function Files({ files, failed, refresh, send = sendFile }: Props) {
  const locale = useKitLocale();
  const t = TEXT[locale];
  const [sending, setSending] = useState<Sending[]>([]);
  const count = useRef(0);
  const set = (id: string, part: Partial<Sending>) =>
    setSending((now) => now.map((one) => (one.id === id ? { ...one, ...part } : one)));
  const zone = useRef<HTMLDivElement>(null);
  const drop = (id: string) => {
    // The keyboard doesn't get lost with a row it stands on.
    if (document.getElementById(id)?.contains(document.activeElement)) zone.current?.focus();
    setSending((now) => now.filter((one) => one.id !== id));
  };
  const size = (bytes: number) => {
    const large = bytes >= 1_000_000;
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: large ? "megabyte" : "kilobyte",
      maximumFractionDigits: large ? 1 : 0,
    }).format(bytes / (large ? 1_000_000 : 1000));
  };
  const percent = new Intl.NumberFormat(locale, { style: "percent" });

  async function start({ id, file, stop }: Sending) {
    set(id, { done: 0, failed: false });
    try {
      await send(file, (done) => set(id, { done }), stop.signal);
      await refresh();
      drop(id);
    } catch {
      set(id, { failed: true });
    }
  }
  function take(chosen: File[]) {
    const added = chosen.map((file) => ({
      id: `sending-${count.current++}`,
      file,
      done: 0,
      failed: false,
      stop: new AbortController(),
    }));
    setSending((now) => [...added, ...now]);
    for (const one of added) void start(one);
  }

  return (
    <div className="flex flex-col gap-6">
      <FileUpload
        multiple
        accept={ACCEPT}
        maxSize={MOST}
        value={[]}
        onValueChange={take}
        onFileReject={(file, why) => toast.add({ title: t.refused[why](file.name) })}
      >
        <FileUploadDropzone ref={zone} />
      </FileUpload>
      <ItemGroup flush className="gap-1">
        {sending.map((one) => (
          <Item key={one.id} id={one.id} size="sm">
            <ItemMedia variant="icon">
              <FileIcon variant="color" name={one.file.name} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle>{one.file.name}</ItemTitle>
              {one.failed ? (
                <ItemDescription className="text-destructive">{t.notSent}</ItemDescription>
              ) : (
                <>
                  <ItemDescription className="tabular-nums">
                    {t.sending(percent.format(one.done), size(one.file.size))}
                  </ItemDescription>
                  <Progress value={one.done * 100} aria-label={one.file.name} />
                </>
              )}
            </ItemContent>
            <ItemActions>
              {one.failed || one.again ? (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t.retry(one.file.name)}
                  disabled={!one.failed}
                  focusableWhenDisabled
                  onClick={() => {
                    set(one.id, { again: true });
                    void start(one);
                  }}
                >
                  <RotateCwIcon />
                </Button>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                aria-label={t.drop(one.file.name)}
                onClick={() => {
                  one.stop.abort();
                  drop(one.id);
                }}
              >
                <XIcon />
              </Button>
            </ItemActions>
          </Item>
        ))}
        {files?.map((one) => (
          <Item key={one.id} size="sm">
            <ItemMedia variant="icon">
              <FileIcon variant="color" name={one.name} />
            </ItemMedia>
            <ItemContent>
              <ItemTitle lines={2} className="text-base">
                {one.name}
              </ItemTitle>
              <ItemDescription>
                {size(one.size)} ·{" "}
                {new Date(one.at).toLocaleDateString(locale, { dateStyle: "medium" })}
              </ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
      {files ? null : failed ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{t.loadFailed}</AlertTitle>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              {t.again}
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <div
          aria-busy="true"
          className="flex animate-in flex-col gap-4 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
        >
          {[1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      )}
    </div>
  );
}

// Example data, and an upload that only pretends: the first one of a session fails halfway.
let tries = 0;
const pretend: Send = async (_file, told, stop) => {
  const breaks = tries++ === 0;
  for (let done = 0; done <= 1 && !stop.aborted; done += 0.05) {
    told(done);
    await new Promise((next) => setTimeout(next, 100));
    if (breaks && done > 0.5) throw new Error("offline");
  }
};
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  // prettier-ignore
  const files: Stored[] = [
    { id: "1", name: zh ? "二楼平面图.pdf" : "Plan of the first floor.pdf", size: 1_840_000, at: "2026-03-30" },
    { id: "2", name: zh ? "工作室照片.jpg" : "Photo of the studio.jpg", size: 3_200_000, at: "2026-03-12" },
    { id: "3", name: zh ? "门窗尺寸.csv" : "Doors and windows.csv", size: 24_000, at: "2026-02-08" },
  ];
  return <Files files={files} refresh={async () => {}} send={pretend} {...props} />;
}
