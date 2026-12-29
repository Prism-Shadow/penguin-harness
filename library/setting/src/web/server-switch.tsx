/**
 * A switch over the whole server (admin only), in its card. On applies at once; off asks first in
 * the danger tone, since everyone on the server loses something with it, and the knob stays on until
 * the answer is yes. A refused write puts it back on the stored value and says why under the card.
 */
import { useEffect, useState, type ReactNode } from "react";
import type { ServerSettingsUpdateRequest } from "@prismshadow/penguin-server/api";
import { Alert, AlertDescription } from "@prismshadow/penguin-kit";
import { S, adminGetSettings, adminPutSettings } from "@prismshadow/penguin-web/internal";
import { failureNode, toastApiError } from "@prismshadow/penguin-web/internal";
import { ConfirmDialog, SettingsCard, SettingsSwitchRow, type RowIcon } from "./settings-kit";

export function ServerSwitchCard({
  setting,
  unread = false,
  failed,
  onStored,
  off,
  row,
  children,
  ...card
}: {
  setting: keyof ServerSettingsUpdateRequest & ("agentApiEnabled" | "companyMode");
  /** What it shows until the server has answered. */
  unread?: boolean;
  /** What went wrong, for the report behind the message. */
  failed: string;
  onStored?: () => Promise<unknown>;
  /** The question before it goes off. */
  off: { title: string; body: string; confirm: string };
  row: { anchor: string; icon: RowIcon; label: string; description: string; status?: ReactNode };
  title: string;
  description?: ReactNode;
  footnote?: ReactNode;
  /** Rows under the switch. */
  children?: ReactNode;
}) {
  /** What the server last confirmed; null until it has answered. */
  const [stored, setStored] = useState<boolean | null>(null);
  const [writing, setWriting] = useState<boolean | null>(null);
  const [error, setError] = useState<ReactNode>(undefined);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let left = false;
    adminGetSettings().then(
      ({ settings }) => !left && setStored(settings[setting]),
      (reason: unknown) => !left && toastApiError(reason),
    );
    return () => {
      left = true;
    };
  }, [setting]);

  const write = async (next: boolean) => {
    if (stored === null || writing !== null) return;
    setWriting(next);
    setError(undefined);
    try {
      const { settings } = await adminPutSettings({ [setting]: next });
      setStored(settings[setting]);
      await onStored?.().catch(() => undefined);
    } catch (reason) {
      setError(failureNode(reason, { what: failed }));
    }
    setWriting(null);
  };

  return (
    <>
      <SettingsCard {...card}>
        <SettingsSwitchRow
          {...row}
          checked={writing ?? stored ?? unread}
          onChange={(next) => (next ? void write(true) : setAsking(true))}
          disabled={stored === null || writing !== null}
        />
        {children}
      </SettingsCard>
      {error !== undefined && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ConfirmDialog
        open={asking}
        title={off.title}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          void write(false);
        }}
        confirmLabel={off.confirm}
        cancelLabel={S.common.cancel}
      >
        {off.body}
      </ConfirmDialog>
    </>
  );
}
