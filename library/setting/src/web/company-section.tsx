/**
 * The company-mode card of Account & users (admin only, server-global): one switch that applies the moment it is flipped —
 * a single PUT to /api/admin/settings, no Save button, and so no draft state to lose. The switch
 * is off on a server nobody has turned it on, which is why the pre-hydration state below is off
 * rather than on; it stays disabled until the stored value arrives and again while a write is in
 * flight, so a second flip cannot race the first. Off stops the organization scheduler, 404s
 * every organization route and hides the mode switch for everyone; on again resumes without
 * backfilling what was missed, and only brings the mode switch back — nobody's shell moves into
 * company mode by it (library/organization/src/web/company/company-state.tsx). A write that fails puts the switch back on the stored
 * value and names the reason on a line under it (a toast would leave the switch and the message
 * on separate surfaces). The auth context is refreshed afterwards because the shell reads the
 * flag from /api/me, not from this page. The mode is a beta; the line under the switch says so
 * wherever the switch stands. Turning it off asks first — it stops every organization on the
 * server at once — and the knob stays on until the answer is yes; turning it on does not ask.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Alert, AlertDescription } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  useAuth,
  useCompany,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { writeCompanyMode } from "./company-mode-write";
import { BuildingIcon } from "kubai-icons-react/line";
import { ConfirmDialog, SettingsCard, SettingsSwitchRow } from "./settings-kit";

/** The person's own switch: whether company mode is in their Project menu. */
export function CompanyPersonalRow({ label, description }: { label: string; description: string }) {
  const { personalEnabled, setPersonalEnabled } = useCompany();
  return (
    <SettingsSwitchRow
      anchor="company-mode"
      icon={BuildingIcon}
      label={label}
      description={description}
      checked={personalEnabled}
      onChange={setPersonalEnabled}
    />
  );
}

export function CompanySection({
  label = S.settings.companyModeServer,
  personal,
}: {
  label?: string;
  /** The person's own switch, where it stands in this card, under everybody's. */
  personal?: ReactNode;
}) {
  const { refresh } = useAuth();
  /** The last value the server confirmed; null until the settings load. */
  const [stored, setStored] = useState<boolean | null>(null);
  /** What the switch shows: the stored value, or the pending one while a write is in flight. */
  const [companyMode, setCompanyMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(undefined);
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void api
      .adminGetSettings()
      .then((res) => {
        if (cancelled) return;
        setStored(res.settings.companyMode);
        setCompanyMode(res.settings.companyMode);
      })
      .catch((e: unknown) => {
        if (!cancelled) toastApiError(e);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const write = async (next: boolean) => {
    if (stored === null || busy) return;
    // Optimistic: the knob moves with the click, and only a failure moves it back.
    setCompanyMode(next);
    setError(undefined);
    setBusy(true);
    const result = await writeCompanyMode(next, stored, {
      put: api.adminPutSettings,
      describeError: (e) => failureNode(e, { what: "company mode could not be switched" }),
    });
    if (result.status === "applied") {
      setStored(result.companyMode);
      setCompanyMode(result.companyMode);
      // The shell decides whether to draw the mode switch from /api/me; re-pull it so this
      // tab follows its own change without a reload.
      await refresh().catch(() => {});
    } else {
      setCompanyMode(result.revertTo);
      setError(result.error);
    }
    setBusy(false);
  };
  /** On applies at once; off stops every organization, so it runs only from its confirmation. */
  const switchOnCompanyMode = () => void write(true);
  const switchOffCompanyMode = () => void write(false);

  const hydrated = stored !== null;
  return (
    <>
      <SettingsCard title={S.settings.companyModeTitle}>
        {/* The mode is a beta, and this switch signs a whole server up for it: the caution
            stands under its description unconditionally, as its status line. */}
        <SettingsSwitchRow
          anchor="company"
          icon={BuildingIcon}
          label={label}
          description={S.settings.companyModeServerInfo}
          status={S.company.betaNotice}
          checked={companyMode}
          onChange={(next) => {
            if (next) switchOnCompanyMode();
            else setConfirmOff(true);
          }}
          disabled={!hydrated || busy}
        />
        {personal}
      </SettingsCard>
      {/* The reason the switch went back, under the card it went back in. */}
      {error !== undefined && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <ConfirmDialog
        open={confirmOff}
        title={S.settings.companyModeOffTitle}
        onClose={() => setConfirmOff(false)}
        onConfirm={() => {
          setConfirmOff(false);
          switchOffCompanyMode();
        }}
        confirmLabel={S.settings.companyModeOff}
        cancelLabel={S.common.cancel}
      >
        {S.settings.companyModeOffBody}
      </ConfirmDialog>
    </>
  );
}
