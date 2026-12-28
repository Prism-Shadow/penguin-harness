/**
 * The install guide's 「新建空白 Agent」 (plugin-install-guide.tsx): the last choice of the
 * location, and once chosen one step of the install's run — the run creates the Agent carrying
 * the plugin, then goes on to the plugin's apps as for any Agent it added the plugin to.
 *
 * Blank means the default template with nothing installed beyond the plugin and the library's
 * default-install plugins, no model and no description of its own, on this server. Its name is
 * the plugin's title in the UI language; its id is made from the plugin's name (snake_case, the
 * Agent id's shape) without asking a model, and moves on to `_2`, `_3`… past an id this server
 * already holds.
 *
 * Once the Agent exists the page reads it into the list (`BlankAgentSource.onCreated`), so the
 * run's next steps — and Open — find it.
 */
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import type { AgentCreateRequest } from "@prismshadow/penguin-library-plugin/types";
import { ApiError, api } from "@prismshadow/penguin-web/internal";
import { defaultPicks } from "@prismshadow/penguin-web/internal-hub";
import type { PluginPickItem } from "@prismshadow/penguin-web/internal-hub";

/** What the page hands a card for the choice: the library's defaults, and how a new Agent joins the list. */
export interface BlankAgentSource {
  /** This server's plugin library as the create dialog's picker rows; null until it is read. */
  library: PluginPickItem[] | null;
  /**
   * The Agent was created: the page reads it into the install's Agent list. Never rejects — the
   * Agent exists whatever a later read says.
   */
  onCreated: (agent: AgentSummary) => Promise<void>;
  /** The Agent was deleted again (a cancelled install's undo): the page drops it from its list. */
  onDeleted?: (agentId: string) => Promise<void>;
}

/** The longest id the Agent id rule allows, less room for a `_9` suffix. */
const ID_ROOM = 60;
/** How many ids it tries past those already taken. */
const ID_TRIES = 9;

/** The new Agent's id for `plugin`, before any suffix: its name in the Agent id's shape. */
export function blankAgentId(plugin: string): string {
  const slug = plugin
    .toLowerCase()
    .replace(/^@[^/]*\//, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, ID_ROOM)
    .replace(/_+$/, "");
  return /^[a-z][a-z0-9_-]{1,}$/.test(slug) ? slug : `agent_${slug}`.slice(0, ID_ROOM);
}

/**
 * Creates the blank Agent carrying `plugin` (by library name), named `title`, on this server:
 * the Agent as the server returns it. An id the list already shows is skipped before asking, and
 * an id the server refuses as taken (a folder the list does not show) moves on to the next.
 */
export async function createBlankAgent(options: {
  projectId: string;
  plugin: string;
  title: string;
  library: readonly PluginPickItem[] | null;
  /** The Agent ids this server's list already shows. */
  taken: readonly string[];
}): Promise<AgentSummary> {
  const base = blankAgentId(options.plugin);
  // The list on the server's side is the whole list: the library's defaults, then the plugin.
  // With no library read yet, the server adds its defaults itself.
  const plugins =
    options.library === null
      ? [options.plugin]
      : [...new Set([...defaultPicks(options.library), options.plugin])];
  let last: unknown = null;
  for (let n = 1; n <= ID_TRIES + 1; n++) {
    const agentId = n === 1 ? base : `${base}_${n}`;
    if (options.taken.includes(agentId)) continue;
    const body: AgentCreateRequest = {
      agentId,
      name: options.title,
      author: "user",
      plugins,
      defaultPlugins: options.library === null,
    };
    try {
      return (await api.createAgent(options.projectId, body, null)).agent;
    } catch (e) {
      last = e;
      if (!(e instanceof ApiError && e.status === 409)) throw e;
    }
  }
  throw last ?? new Error(base);
}
