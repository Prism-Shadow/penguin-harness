/**
 * What the Settings dialog drew, on the page that has it now. Each of these goes with the commit that
 * draws its page anew.
 */

import { AppearanceSection } from "../appearance-section";
import { ArchivedSessionsSection } from "../archived-sessions-section";
import { GeneralSection } from "../general-section";
import { PluginsSection } from "../plugins-section";
import { ShortcutsSection } from "../shortcuts-section";
import type { PageProps } from "./page";

export function BeforeAccess({ model, machine }: PageProps) {
 return model.viewer.isAdmin ? <PluginsSection host="sandbox" machine={machine} /> : null;
}

export function BeforeStorage(_props: PageProps) {
 return <ArchivedSessionsSection />;
}

export function BeforeKeyboard(_props: PageProps) {
 return <ShortcutsSection />;
}

export function BeforeAppearance(_props: PageProps) {
 return <AppearanceSection />;
}

export function BeforeGeneral(_props: PageProps) {
 return <GeneralSection />;
}
