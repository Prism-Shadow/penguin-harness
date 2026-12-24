/**
 * What a module or a plugin contributes to a page (`SettingsModule.sections`). A page places a part
 * where it belongs, by the part's key, and lists that key in its `PLACES`; a part its page does not
 * place stands after the page's own cards (pages/body.tsx), so none is lost.
 */
import { cn } from "@prismshadow/penguin-kit";
import { NEW_SETTINGS, type SettingsCategoryKey } from "@prismshadow/penguin-web/internal";
import type { ContributedSection } from "../contributed-sections";
import { useSectionProps } from "../section-props";
import { LIT_ROWS } from "../settings-kit";
import { contributedIn, contributedVisible, type SettingsModel } from "../settings-model";

/** A contributed page that joins `category`, under its anchor (its key). */
function ContributedCards({
  category,
  section: { data, code },
}: {
  category: SettingsCategoryKey;
  section: ContributedSection;
}) {
  const props = useSectionProps(data.key, category);
  return (
    <div
      data-settings-anchor={data.key}
      className={cn("flex scroll-mt-6 flex-col gap-6", NEW_SETTINGS && "empty:hidden", LIT_ROWS)}
    >
      <code.Body {...props} />
    </div>
  );
}

/** The contributed part `name` on `page`; nothing while its plugin is not there, or not for this viewer. */
export function ContributedPart({
  page,
  name,
  model,
}: {
  page: SettingsCategoryKey;
  name: string;
  model: SettingsModel;
}) {
  const section = model.contributed.find(
    (s) => s.data.key === name && contributedVisible(s, model.viewer),
  );
  return section === undefined ? null : <ContributedCards category={page} section={section} />;
}

/** The contributed parts that join `category`, in their order, less those the page places itself. */
export function ContributedRest({
  category,
  model,
  placed = [],
}: {
  category: SettingsCategoryKey;
  model: SettingsModel;
  placed?: readonly string[];
}) {
  return contributedIn(category, model.contributed, model.viewer)
    .filter((section) => !placed.includes(section.data.key))
    .map((section) => (
      <ContributedCards key={section.data.key} category={category} section={section} />
    ));
}
