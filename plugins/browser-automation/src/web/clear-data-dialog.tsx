/**
 * Clear browsing data: which of the built-in browser's stores to empty — sign-ins, the cache, site
 * storage, history — in the kit's confirmation (an AlertDialog with a checkbox per store). Every
 * kind starts checked on each opening; the confirm stays disabled while none is.
 */
import { useEffect, useId, useState } from "react";
import { Checkbox, Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import * as api from "./api";
import type { BuiltinBrowserStorage } from "./api";
import { apiErrorText, toastApiError } from "@prismshadow/penguin-web-plugin";
import { browserState } from "./browser-store";
import { ConfirmDialog } from "./browser-kit";
import { S } from "./strings";

type ClearKind = BuiltinBrowserStorage | "history";

const KINDS: readonly ClearKind[] = ["cookies", "cache", "storage", "history"];

function kindLabel(kind: ClearKind): string {
  switch (kind) {
    case "cookies":
      return S.builtinBrowser.clearCookies;
    case "cache":
      return S.builtinBrowser.clearCache;
    case "storage":
      return S.builtinBrowser.clearStorage;
    case "history":
      return S.builtinBrowser.clearHistory;
  }
}

export function ClearDataDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const id = useId();
  const [chosen, setChosen] = useState<ReadonlySet<ClearKind>>(() => new Set(KINDS));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setChosen(new Set(KINDS));
  }, [open]);

  const toggle = (kind: ClearKind, on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (on) next.add(kind);
      else next.delete(kind);
      return next;
    });

  const run = async () => {
    const { scope, projectId } = browserState();
    const storages = KINDS.filter(
      (kind): kind is BuiltinBrowserStorage => kind !== "history" && chosen.has(kind),
    );
    setBusy(true);
    try {
      if (storages.length > 0)
        await api.clearBuiltinBrowserData(storages, {
          sessionId: scope,
          ...(projectId === null ? {} : { projectId }),
        });
      if (chosen.has("history")) await api.clearBuiltinBrowserHistory();
      toastSuccess(S.builtinBrowser.clearDone);
      onClose();
    } catch (err) {
      toastApiError(err, { text: S.builtinBrowser.clearFailed(apiErrorText(err)) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ConfirmDialog
      open={open}
      title={S.builtinBrowser.clearTitle}
      onClose={onClose}
      onConfirm={() => void run()}
      confirmLabel={S.builtinBrowser.clearConfirm}
      cancelLabel={S.common.cancel}
      confirmDisabled={chosen.size === 0}
      busy={busy}
    >
      <p>{S.builtinBrowser.clearBody}</p>
      <FieldGroup className="gap-3">
        {KINDS.map((kind) => (
          <Field key={kind} orientation="horizontal">
            <Checkbox
              id={`${id}-${kind}`}
              checked={chosen.has(kind)}
              disabled={busy}
              onCheckedChange={(on) => toggle(kind, on)}
            />
            <FieldLabel htmlFor={`${id}-${kind}`}>{kindLabel(kind)}</FieldLabel>
          </Field>
        ))}
      </FieldGroup>
    </ConfirmDialog>
  );
}
