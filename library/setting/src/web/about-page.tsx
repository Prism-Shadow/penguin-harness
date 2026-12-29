/**
 * Settings › General: the app and its version, software updates (the update button beside the
 * account opens this page at its update card; it absorbed the update dialog), the release notes,
 * and the credits and licences. The body is the Web App's (components/account/app-info-dialog.tsx),
 * which owns the update flow.
 */
import { AppInfoPanel } from "@prismshadow/penguin-web/internal";

export function AboutPage() {
  return <AppInfoPanel />;
}
