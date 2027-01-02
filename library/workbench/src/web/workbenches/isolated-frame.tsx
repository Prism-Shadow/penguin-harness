import { useEffect, useRef, useState } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import { workbenchesBase } from "../api";
import type { WorkbenchTab } from "./workbench-tabs";

export type Selection = {
  path: string;
  name: string;
  unavailable(): void;
  read(signal: AbortSignal): Promise<Blob>;
};

export function IsolatedFrame({
  projectId,
  agentId,
  tab,
  selection,
}: {
  projectId: string;
  agentId: string;
  tab: WorkbenchTab;
  selection?: Selection;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [target, setTarget] = useState<URL>();
  const [failed, fail] = useState(false);
  const current = useRef(selection);
  current.current = selection;
  const connect = useRef<() => void>(() => {});
  const endpoint =
    workbenchesBase(projectId, agentId) +
    "/" +
    encodeURIComponent(tab.workbenchId) +
    "/frame/" +
    encodeURIComponent(tab.key);
  useEffect(() => {
    if (target || failed) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function open() {
      if (tab.machineId !== null) throw Error();
      const url = new URL(endpoint, location.origin);
      if (current.current) url.searchParams.set("document", crypto.randomUUID());
      const response = await fetch(url, {
        mode: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw Error();
      const site = new URL((await response.json()).url);
      if (
        site.origin === location.origin ||
        !site.hostname.startsWith("wb-") ||
        (site.protocol !== "https:" &&
          !(site.protocol === "http:" && site.hostname.endsWith(".localhost")))
      )
        throw Error();
      if (!signal.aborted) setTarget(site);
    }
    void open().catch(() => {
      if (!signal.aborted) fail(true);
    });
    return () => controller.abort();
  }, [endpoint, tab.machineId, target, failed]);

  useEffect(() => {
    if (failed) {
      current.current?.unavailable();
      return;
    }
    if (!target) return;
    let port: MessagePort | undefined;
    let read: AbortController | undefined;
    let last = performance.now();
    // Activity reconnects the channel. A surviving SDK acknowledges without asking for bytes again.
    function close() {
      read?.abort();
      port?.close();
    }
    connect.current = () => {
      const win = frame.current?.contentWindow;
      if (!win) return;
      close();
      const { port1, port2 } = new MessageChannel();
      port = port1;
      const controller = new AbortController();
      read = controller;
      const { signal } = controller;
      let requested = false;
      port.onmessage = async ({ data }) => {
        if (signal.aborted || (data !== "ready" && data !== "pong")) return;
        last = performance.now();
        const input = current.current;
        if (!input || requested || data !== "ready") return;
        requested = true;
        try {
          const file = await input.read(signal);
          if (!signal.aborted) port1.postMessage({ file, name: input.name, path: input.path });
        } catch {
          if (!signal.aborted) fail(true);
        }
      };
      win.postMessage(
        { type: "penguin:isolated", lang: document.documentElement.lang },
        target.origin,
        [port2],
      );
    };
    connect.current();
    function checkPreview() {
      if (document.hidden) last = performance.now();
      if (performance.now() - last > 10000) fail(true);
      else port?.postMessage("ping");
    }
    // Standalone pages can receive the locale without implementing the file SDK.
    const timer = current.current ? window.setInterval(checkPreview, 1000) : undefined;
    return () => {
      window.clearInterval(timer);
      connect.current = () => {};
      close();
    };
  }, [target, failed]);

  if (failed)
    return (
      <p role="status" className="p-4">
        {S.workbenches.frameUnavailable}
      </p>
    );
  return target ? (
    <iframe
      ref={frame}
      className="h-full w-full border-0"
      sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer"
      src={target.href}
      title={tab.title}
      onLoad={() => connect.current()}
    />
  ) : null;
}
