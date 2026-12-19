import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import { ConfirmModal, ICONS } from "@prismshadow/penguin-ui";
import { localizedText, S, useLocale } from "@prismshadow/penguin-web/internal";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";
import { StdioDisclosure } from "./plugin-mcp";
import type { PluginUpdatePlan } from "./plugins-page";

/** Review the same snapshot that will be submitted, even if a search hides some of its rows. */
export function MarketUpdateReview({
  plan,
  agentNames,
  library,
  busy,
  onClose,
  onConfirm,
}: {
  plan: PluginUpdatePlan;
  agentNames: ReadonlyMap<string, string>;
  library: readonly PluginItem[];
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { locale } = useLocale();
  const title = S.todo.pluginsConfirmTitle(plan.plugins.length, plan.perAgent.length);
  const affected = new Map<string, string[]>(plan.plugins.map((name) => [name, []]));
  const labels = [...agentNames.values()];
  for (const { agentId, names } of plan.perAgent) {
    const label = agentNames.get(agentId) ?? agentId;
    // A display name can be shared by several agents in this project.
    const display =
      labels.indexOf(label) === labels.lastIndexOf(label) ? label : `${label} (${agentId})`;
    for (const name of names) affected.get(name)?.push(display);
  }
  const updates = library.filter((plugin) => affected.has(plugin.name));
  const byName = new Map(updates.map((plugin) => [plugin.name, plugin]));
  return (
    <ConfirmModal
      open
      title={title}
      tone="primary"
      glyph={ICONS.rotateCw}
      widthClass="sm:max-w-lg"
      confirmLabel={plan.plugins.length > 1 ? S.todo.updateAllPlugins : S.skills.updateAction}
      cancelLabel={S.common.cancel}
      busy={busy}
      onClose={() => {
        if (!busy) onClose();
      }}
      onConfirm={onConfirm}
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-base leading-6 font-semibold text-fg">{title}</h2>
          <p className="text-sm text-fg-muted">{S.todo.pluginsConfirmBody}</p>
        </div>
        <ul className="max-h-60 divide-y divide-line overflow-y-auto border-y border-line">
          {[...affected].map(([name, targets]) => {
            const plugin = byName.get(name);
            return (
              <li key={name} className="flex items-start gap-3 px-1 py-3">
                <SkillTile
                  name={plugin?.package ?? name}
                  fallback={ICONS.puzzle}
                  {...(plugin?.icon && { icon: plugin.icon })}
                  colorIcon={plugin?.colorIcon}
                />
                <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
                  <p className="text-sm font-semibold text-fg">
                    {localizedText(locale, plugin?.title || name, plugin?.titleZh)}
                  </p>
                  <p className="text-xs text-fg-muted">{targets.join(S.todo.listSeparator)}</p>
                </div>
              </li>
            );
          })}
        </ul>
        <StdioDisclosure plugins={updates} />
      </div>
    </ConfirmModal>
  );
}
