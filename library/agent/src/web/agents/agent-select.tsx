import { usePluginSection } from "./plugins-subpages";
import { useState, type ReactNode } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { AgentAvatar, GlyphIcon, ICON_SIZE, ICONS, PickerDialog } from "@prismshadow/penguin-ui";
import {
  useAgentAvatarSrc,
  S,
  agentDisplayName,
  employeesLast,
  isEmployee,
} from "@prismshadow/penguin-web/internal";
import { pillClass } from "@prismshadow/penguin-web/internal-hub";
/** A searchable Agent chooser; the dialog owns its background, scroll and focus. */
export function AgentSelect({
  agents,
  selected,
  onSelect,
  empty,
  machineId = null,
}: {
  agents: AgentSummary[];
  selected: AgentSummary | null;
  onSelect: (agent: AgentSummary) => void;
  /** Said when there are no Agents: why, with 「[报告问题]」 when they could not be read. */
  empty: ReactNode;
  /** The machine `agents` lives on, for their pictures; null for this server. */
  machineId?: string | null;
}) {
  const section = usePluginSection();
  const avatarSrc = useAgentAvatarSrc();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const visible = employeesLast(agents).filter((agent) =>
    [agentDisplayName(agent), agent.agentId, agent.description ?? ""].some((text) =>
      text.toLocaleLowerCase().includes(needle),
    ),
  );
  return (
    <>
      <button
        type="button"
        aria-label={S.chat.chooseAgent}
        data-tooltip={S.chat.chooseAgent}
        aria-haspopup="dialog"
        className={`ui-edge ${pillClass}`}
        onClick={() => {
          setQuery("");
          setOpen(true);
        }}
      >
        {selected && (
          <AgentAvatar
            id={selected.agentId}
            size={16}
            className="shrink-0 rounded"
            src={avatarSrc(selected.agentId, machineId)}
          />
        )}
        <span className="min-w-0 truncate">
          {selected ? agentDisplayName(selected) : S.common.loading}
        </span>
      </button>
      <PickerDialog
        open={open}
        onClose={() => setOpen(false)}
        title={S.chat.chooseAgent}
        items={visible}
        itemKey={(agent) => agent.agentId}
        isCurrent={(agent) => agent.agentId === selected?.agentId}
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder={S.agent.searchAgents}
        emptyText={agents.length === 0 ? empty : S.agent.noMatches}
        groupLabel={(agent) => (isEmployee(agent) ? S.agent.employeesSection : null)}
        onPick={(agent) => {
          onSelect(agent);
          setOpen(false);
        }}
        renderRow={(agent) => (
          <>
            <AgentAvatar
              id={agent.agentId}
              size={20}
              className="shrink-0 rounded"
              src={avatarSrc(agent.agentId, machineId)}
            />
            <span
              className="min-w-0 flex-1 truncate"
              data-tooltip={[
                agentDisplayName(agent),
                agent.description,
                ...(agent.employments ?? []).map((job) =>
                  S.agent.employmentLine(job.orgName, job.title),
                ),
              ]
                .filter(Boolean)
                .join("\n")}
              data-tooltip-content="text"
              data-tooltip-extra={Boolean(agent.description || agent.employments?.length)}
            >
              {agentDisplayName(agent)}
            </span>
            <span
              className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-fg-subtle"
              aria-label={S.skills.skillCount(agent.skillCount)}
              data-tooltip={S.skills.skillCount(agent.skillCount)}
              data-tooltip-extra
            >
              <GlyphIcon d={ICONS.bookOpen} size={ICON_SIZE.inlineGlyph} />
              <span aria-hidden>{agent.skillCount}</span>
            </span>
            {section && (
              <span
                className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-fg-subtle"
                aria-label={section.countLabel(section.count(agent))}
                data-tooltip={section.countLabel(section.count(agent))}
                data-tooltip-extra
              >
                <GlyphIcon d={section.glyph} size={ICON_SIZE.inlineGlyph} />
                <span aria-hidden>{section.count(agent)}</span>
              </span>
            )}
          </>
        )}
      />
    </>
  );
}
