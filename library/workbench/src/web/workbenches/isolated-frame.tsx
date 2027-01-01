import { useEffect, useState } from "react";
import { S } from "@prismshadow/penguin-web/internal";
import { workbenchesBase } from "../api";
import type { WorkbenchTab } from "./workbench-tabs";

export function IsolatedFrame({
  projectId,
  agentId,
  tab,
}: {
  projectId: string;
  agentId: string;
  tab: WorkbenchTab;
}) {
  const [target, setTarget] = useState<URL>();
  const [failed, fail] = useState(false);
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

  if (failed)
    return (
      <p role="status" className="p-4">
        {S.workbenches.frameUnavailable}
      </p>
    );
  return target ? (
    <iframe
      className="h-full w-full border-0"
      sandbox="allow-scripts allow-same-origin"
      referrerPolicy="no-referrer"
      src={target.href}
      title={tab.title}
    />
  ) : null;
}
