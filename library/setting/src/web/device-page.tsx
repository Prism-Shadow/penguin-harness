/**
 * Settings › This device, in the desktop app's own window only: what belongs to the app on this
 * computer and is not synced with the account — the tray icon, the `penguin` command, and (from
 * the browser-automation plugin, through `SettingsSectionData.category`) which browser Agents use.
 *
 * The tray icon is the shell's, so it is read from the shell rather than a store; anything the
 * shell has not told us reads as on, its own default. The switch answers the click and a refused
 * write snaps it back, saying why. Keeping the app in the tray when its window closes is the tray
 * menu's own check item, which the shell does not expose to the page; the footnote says where it
 * is. The `penguin` command's install is a host command (admins only, like every host command):
 * the row is there while the shell offers it.
 */
import { useEffect, useState } from "react";
import type { HostCommandOffer } from "@prismshadow/penguin-server/api";
import { Button } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  toastApiError,
  useAuth,
  useInstantSetting,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { DockIcon, TerminalIcon } from "kubai-icons-react/line";
import { SettingsCard, SettingsRow, SettingsSwitchRow } from "./settings-kit";

/** The host command that installs the `penguin` command. */
const INSTALL_CLI = "install-cli";

export function TrayIconRow() {
  const [trayIcon, setTrayIcon] = useState(true);
  useEffect(() => {
    let live = true;
    void api.getDesktopTray().then(
      (res) => {
        if (live) setTrayIcon(res.status?.showTrayIcon ?? true);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const tray = useInstantSetting(trayIcon, async (next: boolean) => {
    await api.setDesktopTray({ showTrayIcon: next });
    setTrayIcon(next);
  });
  return (
    <SettingsSwitchRow
      anchor="tray-icon"
      icon={DockIcon}
      label={S.settings.trayIcon}
      description={S.settings.trayIconInfo}
      checked={tray.value}
      onChange={(next) => void tray.set(next)}
      disabled={tray.busy}
    />
  );
}

/** The shell's offer to install the `penguin` command; null for a member and until it is made. */
export function useCliOffer(): HostCommandOffer | null {
  const isAdmin = useAuth().user?.isAdmin === true;
  const [cli, setCli] = useState<HostCommandOffer | null>(null);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    void api.getHostCommands().then(
      (res) => {
        if (live) setCli(res.offers?.find((o) => o.command === INSTALL_CLI) ?? null);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [isAdmin]);
  return cli;
}

export function CliRow({ offer }: { offer: HostCommandOffer }) {
  const { locale } = useLocale();
  return (
    <SettingsRow
      anchor="cli"
      icon={TerminalIcon}
      label={S.settingsPage.cli}
      description={S.settingsPage.hints.cli}
    >
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          void api.runHostCommand(offer.command).catch((err: unknown) => toastApiError(err))
        }
      >
        {locale === "zh" ? offer.labelZh : offer.label}
      </Button>
    </SettingsRow>
  );
}

export function DevicePage() {
  const cli = useCliOffer();
  return (
    <>
      <SettingsCard title={S.settingsPage.desktopCard} footnote={S.settingsPage.closeToTrayNote}>
        <TrayIconRow />
      </SettingsCard>
      {cli !== null && (
        <SettingsCard title={S.settingsPage.cli}>
          <CliRow offer={cli} />
        </SettingsCard>
      )}
    </>
  );
}
