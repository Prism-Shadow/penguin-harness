/**
 * What the Settings route draws for an address: one of the eight pages (pages/body.tsx), with the
 * sub-pages of the parts that plugins add to them, or a plugin's own page of options.
 */
import { Navigate } from "react-router";
import {
  settingsPath,
  type SettingsCategoryKey,
  type SettingsPageKey,
} from "@prismshadow/penguin-web/internal";
import { PluginOptionsPage } from "./plugins-pages";
import { useContributionsSettled } from "./contributions-settled";
import { useSectionProps } from "./section-props";
import { contributedIn, type SettingsModel } from "./settings-model";
import { SubPageHero } from "./settings-heroes";
import { SettingsPageBody } from "./pages/body";

/**
 * Whether a page is a browser of its own that fills the pane (its list scrolls inside it, under
 * its toolbar), rather than a column of cards the page scrolls.
 */
export function fillsPane(category: SettingsCategoryKey, sub: readonly string[]): boolean {
  return category === "storage" && sub[0] === "archived";
}

/**
 * A contributed page's own sub-page (`/settings/<category>/<page>/<sub-page>`, without `<page>`
 * where that is the category's name too). One that is not
 * there falls back to its category, once the contributions are known.
 */
function ContributedSubPage({
  category,
  sub,
  model,
}: {
  category: SettingsCategoryKey;
  sub: readonly string[];
  model: SettingsModel;
}) {
  const settled = useContributionsSettled();
  const [key = "", name = ""] = sub.length === 1 ? [category, ...sub] : sub;
  const props = useSectionProps(key, category);
  const section = contributedIn(category, model.contributed, model.viewer).find(
    (s) => s.data.key === key,
  );
  const pages = section?.code.pages;
  const page =
    sub.length <= 2 && pages !== undefined && Object.hasOwn(pages, name) ? pages[name] : undefined;
  if (section === undefined || page === undefined) {
    return settled || section !== undefined ? (
      <Navigate replace to={settingsPath({ category })} />
    ) : null;
  }
  return (
    <>
      <SubPageHero
        icon={page.icon ?? section.data.icon}
        title={page.label()}
        description={page.info?.()}
      />
      <page.Body key={name} {...props} />
    </>
  );
}

export function CategoryBody({
  category,
  sub,
  machine,
  model,
}: {
  category: SettingsPageKey | "plugins";
  sub: readonly string[];
  machine: string | null;
  model: SettingsModel;
}) {
  if (category === "plugins") {
    return <PluginOptionsPage name={sub.join("/")} machine={machine} model={model} />;
  }
  return (
    <SettingsPageBody
      page={category}
      sub={sub}
      machine={machine}
      model={model}
      contributedSubPage={<ContributedSubPage category={category} sub={sub} model={model} />}
    />
  );
}
