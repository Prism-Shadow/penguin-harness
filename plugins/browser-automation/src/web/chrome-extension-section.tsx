/**
 * Settings › Server › Chrome extension (admin only), a page this feature contributes to the Settings
 * dialog (`SettingsModule.sections`): "Allow Chrome extension connections", the
 * server-wide switch over the agents driving users' own Chromes (`browserExtensionsEnabled` in
 * /api/admin/settings, on by default).
 *
 * Turning it on asks first: every user can then let agents at the sites they are signed in to.
 * Turning it off asks in the danger tone — every user's extension disconnects at once and no agent
 * on the server can use a Chrome. The knob stays where it is until the answer is yes. Pairings survive
 * either way. A write that fails puts the knob back on the stored value and says why under it.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { ServerSettingsResponse } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
} from "@prismshadow/penguin-kit";
import { PuzzleIcon } from "kubai-icons-react/line";
import * as api from "./api";
import { S } from "./strings";
import { failureNode, toastApiError } from "@prismshadow/penguin-web-plugin";
import { ConfirmDialog, SwitchRow } from "./browser-kit";
import { ExtensionsOnConfirm } from "./chrome-confirm";

/** Turns the switch off on the server. Reached only through the confirm. */
const switchOffExtensions = (): Promise<ServerSettingsResponse> => api.putExtensionsSwitch(false);

/**
 * The question before the switch goes off: the danger tone and what follows. Answered yes, it
 * says the write began, writes the switch off, and hands the outcome on: the stored value, or
 * the failure.
 */
export function ExtensionsOffConfirm({
  open,
  onClose,
  onWriting,
  onSettled,
}: {
  open: boolean;
  onClose: () => void;
  onWriting: () => void;
  onSettled: (outcome: { enabled: boolean } | { error: unknown }) => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title={S.browserSettings.offTitle}
      onClose={onClose}
      onConfirm={() => {
        onClose();
        onWriting();
        switchOffExtensions().then(
          (res) => onSettled({ enabled: res.settings.browserExtensionsEnabled }),
          (error: unknown) => onSettled({ error }),
        );
      }}
      confirmLabel={S.browserSettings.off}
      cancelLabel={S.common.cancel}
    >
      {S.browserSettings.offBody}
    </ConfirmDialog>
  );
}

export function ChromeExtensionSection() {
  /** The last value the server confirmed; null until the settings load. */
  const [stored, setStored] = useState<boolean | null>(null);
  /** What the switch shows: the stored value, or the pending one while a write is in flight. */
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(undefined);
  const [confirmOff, setConfirmOff] = useState(false);
  const [confirmOn, setConfirmOn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api
      .getExtensionsSwitch()
      .then((res) => {
        if (cancelled) return;
        setStored(res.settings.browserExtensionsEnabled);
        setEnabled(res.settings.browserExtensionsEnabled);
      })
      .catch((e: unknown) => {
        if (!cancelled) toastApiError(e);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Where a write landed: the stored value, or back to the last one with the reason. */
  const settle = (outcome: { enabled: boolean } | { error: unknown }, previous: boolean) => {
    if ("enabled" in outcome) {
      setStored(outcome.enabled);
      setEnabled(outcome.enabled);
    } else {
      setEnabled(previous);
      setError(
        failureNode(outcome.error, { what: "the Chrome extension link could not be switched" }),
      );
    }
    setBusy(false);
  };

  const turnOn = () => {
    if (stored === null || busy) return;
    setEnabled(true);
    setError(undefined);
    setBusy(true);
    api.putExtensionsSwitch(true).then(
      (res) => settle({ enabled: res.settings.browserExtensionsEnabled }, stored),
      (err: unknown) => settle({ error: err }, stored),
    );
  };

  return (
    <section className="flex flex-col gap-6">
      <InsetGroup>
        <InsetGroupLabel>{S.settings.chromeExtensionTitle}</InsetGroupLabel>
        <InsetGroupContent>
          <SwitchRow
            anchor="chrome-extension"
            icon={PuzzleIcon}
            label={S.browserSettings.allow}
            description={S.settings.chromeExtensionInfo}
            checked={enabled}
            onChange={(next) => {
              if (next) setConfirmOn(true);
              else setConfirmOff(true);
            }}
            disabled={stored === null || busy}
          />
        </InsetGroupContent>
      </InsetGroup>
      {error !== undefined && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ExtensionsOnConfirm
        open={confirmOn}
        onClose={() => setConfirmOn(false)}
        onConfirm={turnOn}
      />
      <ExtensionsOffConfirm
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        onWriting={() => {
          setEnabled(false);
          setError(undefined);
          setBusy(true);
        }}
        onSettled={(outcome) => settle(outcome, stored ?? true)}
      />
    </section>
  );
}
