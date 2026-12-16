/**
 * The install flow's Agent list's first row, 「新建空白 Agent」 (plugin-card.tsx): its 「新建」
 * opens the Agents page's Create agent dialog over the list, prefilled for a blank Agent that
 * carries the plugin — the plugin's title in the UI language as the name, the plugin ticked, and
 * this server as the place (the dialog is given no machine, so it offers none). The id is left to
 * the dialog's own ways of getting one: typed, or generated from the name. Everything else is that
 * dialog's as well: its id check, the confirmation a stdio MCP server asks for, its errors. Blank
 * means the default template with nothing installed beyond what the form ticks, and no model or
 * description of its own.
 *
 * Once the Agent exists the page reads it into the list (`BlankAgentSource.onCreated`), the
 * dialog closes, and the list it sat over stays open with the new row reading Installed. One
 * Escape closes the dialog on top and leaves the list: both join the overlays' shared Escape stack.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type { PluginItem } from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  Item,
  ItemActions,
  ItemContent,
  ItemMedia,
  ItemTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { toastSuccess } from "@prismshadow/penguin-ui";
import { BotIcon } from "lucide-react";
import { S, agentDisplayName } from "@prismshadow/penguin-web/internal";
import { CreateAgentDialog, defaultPicks } from "@prismshadow/penguin-web/internal-hub";
import type { CreateAgentDraft, PluginPickItem } from "@prismshadow/penguin-web/internal-hub";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** What the page hands a card for the row: the picker's library, and how a new Agent joins the list. */
export interface BlankAgentSource {
  /** This server's plugin library as the create dialog's picker rows; null until it is read. */
  library: PluginPickItem[] | null;
  /**
   * The Agent was created: the page reads it into the install flow's Agent list. Never rejects — the
   * Agent exists whatever a later read says.
   */
  onCreated: (agent: AgentSummary) => Promise<void>;
}

/** The create form's prefill for a blank Agent carrying `plugin`, named `title`. */
export function blankAgentDraft(
  plugin: Pick<PluginItem, "name">,
  title: string,
  library: readonly PluginPickItem[] | null,
): Partial<CreateAgentDraft> {
  // The library's default-install plugins stay ticked beside this one: a
  // prefilled list is the whole list Create sends, so leaving them out would skip them.
  return { name: title, plugins: [...new Set([...defaultPicks(library), plugin.name])] };
}

/**
 * The first row of the install flow's Agent list, an `Item` as the Agent rows under it are: a
 * title and a short verb, the row's height and button width the same as theirs. What the verb
 * opens (Create Agent with this plugin picked) is its hover and its description.
 */
export function BlankAgentRow({ disabled, onOpen }: { disabled: boolean; onOpen: () => void }) {
  return (
    <Item size="sm">
      {/* The Agent rows' media column: a tile the size of their avatars, so the titles share an edge. */}
      <ItemMedia>
        <span className="grid size-6 place-items-center rounded-md bg-muted text-muted-foreground">
          <BotIcon aria-hidden className="size-3.5" />
        </span>
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{S.plugins.blankAgent}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="sm"
                variant="outline"
                disabled={disabled}
                aria-description={S.plugins.blankAgentHint}
                onClick={onOpen}
              />
            }
          >
            {S.plugins.blankAgentCreate}
          </TooltipTrigger>
          <TooltipContent>{S.plugins.blankAgentHint}</TooltipContent>
        </Tooltip>
      </ItemActions>
    </Item>
  );
}

/** The Create agent dialog for a blank Agent carrying `plugin`, over the install flow's Agent list. */
export function BlankAgentDialog({
  plugin,
  title,
  projectId,
  source,
  onClose,
  ...presence
}: {
  plugin: Pick<PluginItem, "name">;
  /** The plugin's title in the UI language: the new Agent's name until the user changes it. */
  title: string;
  projectId: string | null;
  source: BlankAgentSource;
  onClose: () => void;
} & DialogPresenceProps) {
  return (
    <CreateAgentDialog
      open
      {...presence}
      projectId={projectId}
      library={source.library}
      libraryError={null}
      initial={blankAgentDraft(plugin, title, source.library)}
      onClose={onClose}
      onCreated={async (_agentId, _machineId, agent) => {
        // Read into the list before the dialog closes, so the row is there when the list shows.
        await source.onCreated(agent);
        toastSuccess(S.plugins.blankAgentCreatedToast(agentDisplayName(agent)));
        onClose();
      }}
    />
  );
}
