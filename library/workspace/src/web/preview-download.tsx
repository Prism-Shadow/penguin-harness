import { useEffect, useRef, useState } from "react";
import type { usePreviewPlugin } from "@prismshadow/penguin-library-plugin/web";
import { Button, Tooltip } from "@prismshadow/penguin-ui";
import {
  formatBytes,
  localizedText,
  S,
  toastApiError,
  useLocale,
} from "@prismshadow/penguin-web/internal";

export function PreviewDownload({
  offer,
  extension,
  emptyPane,
  onInstall,
}: {
  offer: NonNullable<ReturnType<typeof usePreviewPlugin>>;
  extension: string;
  emptyPane: boolean;
  onInstall: (signal: AbortSignal) => Promise<void>;
}) {
  const { entry, allowed, ready } = offer;
  const title = localizedText(useLocale().locale, entry.title ?? entry.name, entry.titleZh);
  const bytes = entry.downloadBytes;
  const size =
    !ready && bytes && Number.isSafeInteger(bytes) && bytes > 0 ? formatBytes(bytes) : "";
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
      await onInstall(signal);
    } catch (err) {
      if (!signal.aborted) toastApiError(err, { text: S.files.previewInstallFailed });
    } finally {
      fetching.current = null;
      setBusy(false);
    }
  };
  const button = (
    <Tooltip
      label={S.files.installPreviewHint(title) + " · " + entry.name + "@" + entry.version}
      placement="bottom"
    >
      <Button size="sm" disabled={busy || !allowed} onClick={() => void install()}>
        {busy
          ? S.files.installingPreview
          : !allowed
            ? S.files.adminPreview
            : S.files.installPreview(extension.toUpperCase(), size)}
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
