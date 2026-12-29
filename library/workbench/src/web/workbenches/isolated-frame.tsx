import { useEffect, useRef, useState } from "react";
import { Button } from "@prismshadow/penguin-ui";
import {
  S,
  WORKSPACE_UPLOAD_LIMIT_MB,
  documentLangFor,
  useLocale,
  useTheme,
  readDocumentTheme,
  type WorkbenchTab,
} from "@prismshadow/penguin-web/internal";

export interface SelectedFile {
  path: string;
  name: string;
  scope: string;
  version?: string;
  checkVersion(signal: AbortSignal): Promise<string | null>;
  read(
    signal: AbortSignal,
    pinned?: string,
  ): Promise<{ file: Blob; revision: string | null; pinned?: { path: string; tag: string } }>;
  pin(tag: string | null): void;
  addReference?: (anchor: string, excerpt: string, version?: string) => void;
  saveText?: (text: string, expected: string) => Promise<string | null>;
  excerpt(signal: AbortSignal): Promise<string>;
}

type Props = { projectId: string; agentId: string; tab: WorkbenchTab; file?: SelectedFile };
type Proposal = { apply: (approved: boolean) => void };

// The frame, its port and the file capabilities have exactly one lifetime.
// Changes to the file never reload an editor with pending changes.
export function IsolatedFrame({ projectId, agentId, tab, file }: Props) {
  const labels = S.workbenches;
  const frame = useRef<HTMLIFrameElement>(null);
  const [url, setUrl] = useState("");
  const [failure, fail] = useState("");
  const [excerpt, setExcerpt] = useState("");
  const [proposal, confirm] = useState<Proposal | null>(null);
  const port = useRef<MessagePort | null>(null);
  const current = useRef(file);
  current.current = file;
  const lang = documentLangFor(useLocale().locale);
  const { dark, appliedTheme, accent, textSize, fontLatin, fontCjk } = useTheme();
  const theme = useRef(() => ({}));
  theme.current = () => {
    const { fontSize, vars, attrs } = readDocumentTheme(document);
    return { lang, dark, fontSize, vars, attrs };
  };
  useEffect(() => {
    const id = requestAnimationFrame(() => port.current?.postMessage({ theme: theme.current() }));
    return () => cancelAnimationFrame(id);
  }, [lang, dark, appliedTheme, accent, textSize, fontLatin, fontCjk]);
  useEffect(() => {
    port.current?.postMessage({ version: file?.version });
  }, [file?.version]);

  const mount = useRef<() => void>(() => {});
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const key = file && "penguin:frame:" + JSON.stringify([file.scope, tab.tabId, file.path]);
    let last = performance.now();
    let ready = false;
    let pending = false;
    let revision: string | null = null;
    const marker = (version: string | null) =>
      JSON.stringify([tab.uiRev, version ?? file?.version]);
    function close() {
      controller.abort();
      port.current?.close();
      port.current = null;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    }
    function stop(reason: string, block = false) {
      if (signal.aborted) return;
      close();
      if (block && key) {
        try {
          sessionStorage.setItem(key, marker(revision));
        } catch {}
      }
      confirm(null);
      fail(reason);
    }
    const visible = () => {
      last = performance.now();
    };
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      if (performance.now() - last > (ready ? 5000 : 12000))
        return stop(ready ? labels.framePaused : labels.frameUnavailable, true);
      port.current?.postMessage("ping");
    }, 1000);

    async function handle(data: Record<string, unknown>) {
      signal.throwIfAborted();
      const selected = current.current;
      if (!selected) throw Error();
      const { op, path, version: expected, blob, anchor, excerpt } = data;
      if (op === "read" || op === "pinned") {
        if (op === "pinned" && typeof path !== "string") throw Error();
        const snapshot = await selected.read(
          signal,
          op === "pinned" ? (path as string) : undefined,
        );
        if (op === "read") revision = snapshot.revision;
        return snapshot;
      }
      // A cross-process click can reach this port before the browser transfers
      // focus from the composer. Wait for that blur, never grant focus ourselves.
      if (document.activeElement !== frame.current && navigator.userActivation.isActive) {
        await new Promise<void>((resolve) => {
          const done = () => {
            window.clearTimeout(timeout);
            window.removeEventListener("blur", done);
            resolve();
          };
          const timeout = window.setTimeout(done, 120);
          window.addEventListener("blur", done, { once: true, signal });
        });
        signal.throwIfAborted();
      }
      if (document.activeElement !== frame.current || !navigator.userActivation.isActive)
        throw Error();
      if (
        op === "pin" &&
        (data.tag === null || (typeof data.tag === "string" && data.tag.length <= 128))
      )
        return selected.pin(data.tag);
      if (
        op === "cite" &&
        selected.addReference &&
        expected === revision &&
        typeof anchor === "string" &&
        typeof excerpt === "string"
      )
        return selected.addReference(anchor, excerpt, revision ?? undefined);
      if (
        op !== "save" ||
        !tab.editText ||
        !selected.saveText ||
        !revision ||
        expected !== revision ||
        !(blob instanceof Blob) ||
        blob.size > WORKSPACE_UPLOAD_LIMIT_MB * 1024 * 1024
      )
        throw Error();
      const approved = await new Promise<boolean>((apply) => confirm({ apply }));
      signal.throwIfAborted();
      if (!approved) throw Error(labels.cancelledWrite);
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        await blob.arrayBuffer(),
      );
      signal.throwIfAborted();
      revision = await selected.saveText(text, revision);
      return revision;
    }
    const start = async () => {
      if (signal.aborted) return;
      if (tab.machineId !== null) return stop(labels.frameUnavailable);
      const [p, a, w, k] = [projectId, agentId, tab.workbenchId, tab.key].map(encodeURIComponent);
      const endpoint = new URL(
        `/api/projects/${p}/agents/${a}/workbenches/${w}/frame/${k}`,
        location.origin,
      );
      if (file && key) {
        endpoint.searchParams.set("document", JSON.stringify([file.scope, file.path]));
        let blocked: string | null = null;
        try {
          blocked = sessionStorage.getItem(key);
        } catch {}
        if (blocked) {
          // A directory listing can still have the old ETag when the agent
          // replaced the file while a different preview was open.
          const actual = await file.checkVersion(signal);
          signal.throwIfAborted();
          if (blocked === marker(actual)) return stop(labels.framePaused);
          try {
            sessionStorage.removeItem(key);
          } catch {}
        }
      }
      const res = await fetch(endpoint, {
        mode: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
      });
      if (!res.ok) throw Error();
      const target = new URL((await res.json()).url);
      if (
        target.origin === location.origin ||
        !target.hostname.startsWith("wb-") ||
        (target.protocol !== "https:" &&
          !(target.protocol === "http:" && target.hostname.endsWith(".localhost")))
      )
        throw Error();
      if (signal.aborted) return;
      mount.current = () => {
        const win = frame.current?.contentWindow;
        if (!win || signal.aborted) return;
        if (port.current) return stop(labels.framePaused, true);
        const { port1, port2 } = new MessageChannel();
        port.current = port1;
        port1.onmessage = async ({ data, ports }) => {
          if (signal.aborted) return;
          if (data === "ready") ready = true;
          if (data === "ready" || data === "pong") {
            last = performance.now();
            return;
          }
          const reply = ports[0];
          if (!reply || !ready) return;
          if (pending) {
            reply.postMessage({ error: labels.frameBusy });
            reply.close();
            return;
          }
          try {
            pending = true;
            const value = await handle(data);
            if (!signal.aborted) reply.postMessage({ value });
          } catch (e) {
            if (!signal.aborted)
              reply.postMessage({
                error: (e instanceof Error && e.message) || labels.frameRejected,
                status: (e as { status?: number })?.status,
              });
          } finally {
            pending = false;
            reply.close();
          }
        };
        const input = current.current;
        win.postMessage(
          {
            type: "penguin:isolated",
            theme: theme.current(),
            file: input && {
              name: input.name,
              path: input.path,
              scope: input.scope,
              version: input.version,
              canCite: !!input.addReference,
              readOnly: !tab.editText || !input.saveText,
            },
          },
          target.origin,
          [port2],
        );
      };
      setUrl(target.href);
    };
    void start().catch(() => stop(labels.frameUnavailable));
    return close;
  }, []);

  useEffect(() => {
    if (!failure || !file) return;
    const abort = new AbortController();
    void file
      .excerpt(abort.signal)
      .then((value) => setExcerpt(value))
      .catch(() => {});
    return () => abort.abort();
  }, [failure]);

  if (failure)
    return (
      <div className="min-h-0 overflow-auto p-3 text-sm">
        <p role="status">{failure}</p>
        {excerpt && (
          <>
            <p className="mt-2 text-xs">{labels.frameExcerpt}</p>
            <pre className="whitespace-pre-wrap break-all">{excerpt}</pre>
          </>
        )}
      </div>
    );
  if (!url) return <span className="p-3 text-sm">{S.common.loading}</span>;
  const decide = (ok: boolean) => {
    proposal?.apply(ok);
    confirm(null);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      {proposal && (
        <div className="flex items-center gap-2 border-b p-2 text-sm">
          <span className="min-w-0 flex-1 truncate">{labels.frameSave(file!.name)}</span>
          <Button size="sm" onClick={() => decide(false)}>
            {S.common.cancel}
          </Button>
          <Button size="sm" onClick={() => decide(true)}>
            {S.common.save}
          </Button>
        </div>
      )}
      <iframe
        ref={frame}
        title={tab.title}
        className="min-h-0 flex-1 border-0"
        src={url}
        sandbox="allow-scripts allow-same-origin allow-downloads"
        referrerPolicy="no-referrer"
        onLoad={() => mount.current()}
      />
    </div>
  );
}
