/**
 * The settings module's interface and its slot: a part of a Settings page that another module
 * brings (`sections`), with its key, group, visibility, glyph and place as data and its name,
 * explanation and body as code. The interface itself carries nothing; the kernel hangs the slot on
 * it (`SettingsPagesSlots` beside `SettingsPages`), and the module keeps the contributions for the
 * pages (contributed-sections.ts). The types are the plugin face's, so a plugin's web half and the
 * boot check judge one shape.
 */
import { Interface, type Slot } from "@prismshadow/penguin-core/kernel";
import type { SettingsSectionCode, SettingsSectionData } from "@prismshadow/penguin-web-plugin";

@Interface()
export abstract class SettingsPages {}

export interface SettingsPagesSlots {
  /** A part of a Settings page, or a plugin's own page of options. */
  sections: Slot<SettingsSectionData, SettingsSectionCode>;
}
