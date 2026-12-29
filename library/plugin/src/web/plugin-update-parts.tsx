/**
 * What an update overwrites on each Agent, so that a person sees exactly what is touched
 * (plugin-status.ts `changedParts`). `partVersions: false` leaves the parts' versions out.
 */
import { Item, ItemContent, ItemGroup, ItemTitle } from "@prismshadow/penguin-kit";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import { S } from "@prismshadow/penguin-web/internal";
import { changedParts, type AgentInstalls } from "./plugin-status";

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
    <ItemGroup variant="outline" className="max-h-60">
      {agents.map((agent) => (
        <Item key={agent.key} size="xs">
          <ItemContent className="text-xs">
            <ItemTitle className="w-full text-xs font-normal">
              <span className="truncate">{agent.name}</span>
            </ItemTitle>
            {changedParts(plugin, agent.installs).map((part) => (
              <span
                key={`${part.kind}:${part.name}`}
                className="mt-0.5 flex items-center justify-between gap-3 text-muted-foreground"
              >
                {part.kind === "hooks" ? (
                  <span className="min-w-0 truncate">{S.plugins.detailHooks}</span>
                ) : part.kind === "mcp" ? (
                  <span className="min-w-0 truncate">
                    <span className="font-mono">{part.name}</span> ({S.plugins.updatePartMcp})
                  </span>
                ) : (
                  <span className="min-w-0 truncate font-mono">{part.name}</span>
                )}
                {part.kind === "mcp" ? (
                  <span className="shrink-0">{S.plugins.updatePartReplaced}</span>
                ) : !partVersions ? null : (
                  <span className="shrink-0 font-mono">
                    {part.installed || "?"} → {part.library}
                  </span>
                )}
              </span>
            ))}
          </ItemContent>
        </Item>
      ))}
    </ItemGroup>
  );
}
