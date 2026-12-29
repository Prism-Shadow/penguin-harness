import { useEffect, useRef, useState } from "react";
import { Button, Tooltip } from "@prismshadow/penguin-ui";
import {
  formatBytes,
  localizedText,
  type PreviewArchive,
  S,
  toastApiError,
  useLocale,
} from "@prismshadow/penguin-web/internal";

export function PreviewDownload({
  archive,
  extension,
  emptyPane,
  onInstall,
}: {
  archive: PreviewArchive;
  extension: string;
  emptyPane: boolean;
  onInstall: (blob: Blob, signal: AbortSignal) => Promise<void>;
}) {
  const title = localizedText(useLocale().locale, archive.title, archive.titleZh);
  const fetching = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => fetching.current?.abort(), []);

  const install = async () => {
    if (fetching.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetching.current = controller;
    setBusy(true);
    try {
      const { url, integrity, bytes } = archive;
      if (!("integrity" in Request.prototype)) throw Error("Missing integrity check");
      const response = await fetch(url, {
        integrity,
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal,
      });
      if (!response.ok) throw Error("Preview download failed: " + response.status);
      const blob = await response.blob();
      if (blob.size !== bytes) throw Error("Unexpected workbench size");
      if (!signal.aborted) await onInstall(blob, signal);
    } catch (err) {
      if (!signal.aborted) toastApiError(err, { text: S.files.previewInstallFailed });
    } finally {
      fetching.current = null;
      setBusy(false);
    }
  };
  const button = (
    <Tooltip label={S.files.installPreviewHint(title)} placement="bottom">
      <Button size="sm" disabled={busy} onClick={() => void install()}>
        {busy
          ? S.files.installingPreview
          : S.files.installPreview(extension.toUpperCase(), formatBytes(archive.bytes))}
      </Button>
    </Tooltip>
  );
  if (!emptyPane) return button;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-fg-muted">
      {title}
      {button}
    </div>
  );
}
