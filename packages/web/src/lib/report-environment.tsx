/**
 * What every problem report knows of where it ran, handed to the report store from
 * the app's root: the version report the sidebar footer and Settings read (`useVersionInfo`) for
 * the version and the OS of the machine serving this window, and how it is installed — a source
 * build says so, otherwise the desktop app in the shell's own window (isDesktopShellWindow) or a
 * server everywhere else.
 * Until the version report arrives a report says "unknown" for them.
 */
import { useEffect } from "react";
// Goes with the last screen that draws penguin-ui's own report dialog.
import { setReportEnvironment as setOlderEnvironment } from "@prismshadow/penguin-ui";
import { UNKNOWN_ENVIRONMENT, installKindOf, osName, setReportEnvironment } from "./report";
import { useAuth } from "../state/auth";
import { isDesktopShellWindow } from "./account-menu";
import { useVersionInfo } from "./use-version-info";

export function ReportEnvironmentSync(): null {
  const { version } = useVersionInfo(true);
  const { sessionVia } = useAuth();
  const desktopShell = isDesktopShellWindow({ sessionVia });
  useEffect(() => {
    const environment =
      version === null
        ? UNKNOWN_ENVIRONMENT
        : {
            version: version.describe,
            install: installKindOf({ channel: version.channel, desktopShell }),
            os: osName(version.runtime),
          };
    setReportEnvironment(environment);
    setOlderEnvironment(environment);
  }, [version, desktopShell]);
  return null;
}
