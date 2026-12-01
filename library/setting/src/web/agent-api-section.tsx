/**
 * Settings › Server › Agent API (admin only): "Allow the Agent API", the server-wide switch over
 * every Agent's public API (`agentApiEnabled` in /api/admin/settings, on by default). Off, every
 * request to the API is refused; each Agent's own switch, approval mode and keys are kept.
 *
 * The switch applies on the flip, like Chrome extension connections'. Turning it on writes at
 * once. Turning it off asks first, in the danger tone — every program calling an Agent fails from
 * then on — and the knob stays on until the answer is yes. A write that fails puts the knob back
 * on the stored value and says why under it.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { ServerSettingsResponse } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  SettingsGroup,
  SettingsSection,
  ToggleRow,
} from "@prismshadow/penguin-ui/primitives";
import * as api from "@prismshadow/penguin-web/internal";
import { S, toneInk, toastApiError, failureNode } from "@prismshadow/penguin-web/internal";

/** Turns the switch off on the server. Reached only through the confirm. */
const switchOffAgentApiServer = (): Promise<ServerSettingsResponse> =>
  api.adminPutSettings({ agentApiEnabled: false });

/**
 * The question before the switch goes off: the danger tone and what follows. Answered yes, it
 * says the write began, writes the switch off, and hands the outcome on: the stored value, or
 * the failure.
 */
export function AgentApiServerOffConfirm({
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
    <AlertDialog open={open} onClose={onClose}>
      <AlertDialogContent title={S.settings.agentApiOffTitle}>
        <AlertDialogBody>
          <p className="text-sm text-fg-muted">{S.settings.agentApiOffConfirm}</p>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onClose}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              onClose();
              onWriting();
              switchOffAgentApiServer().then(
                (res) => onSettled({ enabled: res.settings.agentApiEnabled }),
                (error: unknown) => onSettled({ error }),
              );
            }}
          >
            {S.settings.agentApiOff}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AgentApiSection() {
  /** The last value the server confirmed; null until the settings load. */
  const [stored, setStored] = useState<boolean | null>(null);
  /** What the switch shows: the stored value, or the pending one while a write is in flight. */
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(undefined);
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api
      .adminGetSettings()
      .then((res) => {
        if (cancelled) return;
        setStored(res.settings.agentApiEnabled);
        setEnabled(res.settings.agentApiEnabled);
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
      setError(failureNode(outcome.error, { what: "the Agent API could not be switched" }));
    }
    setBusy(false);
  };

  const turnOn = () => {
    if (stored === null || busy) return;
    setEnabled(true);
    setError(undefined);
    setBusy(true);
    api.adminPutSettings({ agentApiEnabled: true }).then(
      (res) => settle({ enabled: res.settings.agentApiEnabled }, stored),
      (err: unknown) => settle({ error: err }, stored),
    );
  };

  return (
    <SettingsSection>
      <div>
        <SettingsGroup>
          <ToggleRow
            label={S.settings.agentApiToggle}
            checked={enabled}
            onChange={(next) => {
              if (next) turnOn();
              else setConfirmOff(true);
            }}
            disabled={stored === null || busy}
          />
        </SettingsGroup>
        {error !== undefined && <p className={`mt-2 text-xs ${toneInk.danger}`}>{error}</p>}
      </div>
      <AgentApiServerOffConfirm
        open={confirmOff}
        onClose={() => setConfirmOff(false)}
        onWriting={() => {
          setEnabled(false);
          setError(undefined);
          setBusy(true);
        }}
        onSettled={(outcome) => settle(outcome, stored ?? true)}
      />
    </SettingsSection>
  );
}
