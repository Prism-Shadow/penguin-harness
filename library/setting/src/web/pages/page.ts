/** What Settings hands the body of one of its eight pages (pages/<page>/page.tsx). */
import type { SettingsModel } from "../settings-model";

export interface PageProps {
  /** The sub-page's path under the page; empty on the page itself. */
  sub: readonly string[];
  /** The machine the page was asked to open on (`?machine=`). */
  machine: string | null;
  model: SettingsModel;
}
