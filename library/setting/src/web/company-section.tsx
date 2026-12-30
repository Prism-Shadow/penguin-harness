/**
 * Company mode in Settings: the server's switch (admin only) and the person's own. Off for the
 * server stops the organization scheduler and hides the mode for everyone; on again resumes without
 * catching up, and moves nobody's window into the mode.
 */
import type { ReactNode } from "react";
import { S, useAuth, useCompany } from "@prismshadow/penguin-web/internal";
import { BuildingIcon } from "kubai-icons-react/line";
import { ServerSettingsRead } from "./server-settings";
import { ServerSwitchCard } from "./server-switch";
import { SettingsCard, SettingsSwitchRow } from "./settings-kit";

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
  /** The person's own switch, which stands in this card under everybody's. */
  personal?: ReactNode;
}) {
  const words = S.settings;
  // The window decides from /api/me whether to draw the mode's switch: it follows at once.
  const { refresh } = useAuth();
  return (
    <ServerSettingsRead
      otherwise={personal && <SettingsCard title={words.companyModeTitle}>{personal}</SettingsCard>}
    >
      {(read) => (
        <ServerSwitchCard
          read={read}
          setting="companyMode"
          failed="company mode could not be switched"
          onStored={refresh}
          title={words.companyModeTitle}
          row={{
            anchor: "company",
            icon: BuildingIcon,
            label,
            description: words.companyModeServerInfo,
            status: S.company.betaNotice,
          }}
          off={{
            title: words.companyModeOffTitle,
            body: words.companyModeOffBody,
            confirm: words.companyModeOff,
          }}
        >
          {personal}
        </ServerSwitchCard>
      )}
    </ServerSettingsRead>
  );
}
