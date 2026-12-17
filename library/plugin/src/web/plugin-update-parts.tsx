/**
 * What a plugin's update rewrites, per Agent, for the update's confirmation: the Agent's name,
 * then each part whose installed copy differs from the library's, `old → new` (a Skill, the hook
 * package, a workbench), and each of the plugin's MCP servers the Agent carries, which the
 * reinstall replaces whole. It is what makes clear exactly what the overwrite touches — the
 * Plugins page lists every Agent it updates, an Agent's own settings list that one Agent.
 *
 * The rule of what differs is plugin-status.ts `changedParts`; this module only draws it.
 * `partVersions: false` names the parts without their dated versions, for a confirmation that
 * states the change as the plugin's own version instead (Use library version).
 */
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import { S } from "@prismshadow/penguin-web/internal";
import { changedParts, type AgentInstalls } from "./plugin-status";

/** The same overwrite warning precedes a single Agent and a market update across Agents. */
export function PluginUpdateNotice({ title }: { title: string }) {
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      <h2 className="text-base leading-6 font-semibold text-fg">
        {S.plugins.updateConfirmTitle(title)}
      </h2>
      <p className="text-sm text-fg-muted">{S.plugins.updateCopiesWarning}</p>
    </div>
  );
}

export function PluginUpdateParts({
  plugin,
  agents,
  partVersions = true,
}: {
  plugin: PluginItem;
  partVersions?: boolean;
  /** The Agents the update runs on: a key, the name as the dialog says it, what each has installed. */
  agents: ReadonlyArray<{ key: string; name: string; installs: AgentInstalls | undefined }>;
}) {
  return (
    <ul className="max-h-60 divide-y divide-line overflow-y-auto border-y border-line [overflow-wrap:anywhere]">
      {agents.map((agent) => (
        <li key={agent.key} className="space-y-1.5 py-2.5">
          <h3 className="text-sm font-semibold text-fg">{agent.name}</h3>
          <ul className="@container space-y-1.5 text-xs text-fg-muted">
            {changedParts(plugin, agent.installs).map((part) => (
              <li
                key={`${part.kind}:${part.name}`}
                className="flex flex-col gap-x-3 gap-y-0.5 @sm:flex-row @sm:flex-wrap @sm:items-baseline"
              >
                <span>
                  {part.kind === "hooks" ? (
                    S.plugins.detailHooks
                  ) : (
                    <>
                      {S.plugins.partKind[part.kind]}{" "}
                      <span className="font-mono text-fg">{part.name}</span>
                    </>
                  )}
                </span>
                {part.kind === "mcp" ? (
                  <span className="@sm:ml-auto">{S.plugins.updatePartReplaced}</span>
                ) : partVersions ? (
                  <span className="font-mono @sm:ml-auto">
                    {part.installed || "?"} → <span className="text-fg">{part.library}</span>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}
