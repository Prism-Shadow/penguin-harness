/**
 * A searchable Agent chooser: a pill naming the chosen Agent, opening a command list of the
 * Agents — searched by name, id and description, an organization's employees grouped last —
 * where a click or Enter on a row commits the pick and closes it. Escape or a press outside
 * closes it without one.
 */
import { useState, type ReactNode } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  Button,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@prismshadow/penguin-kit";
import { AnvilIcon, BookOpenIcon } from "lucide-react";
import {
  useAgentAvatarSrc,
  S,
  agentDisplayName,
  employeesLast,
  isEmployee,
} from "@prismshadow/penguin-web/internal";
import { AgentMark, Tip } from "./kit-parts";

/** One count on a row: its icon and number, named in full for screen readers and the hint. */
function RowCount({
  icon: Icon,
  count,
  label,
}: {
  icon: typeof BookOpenIcon;
  count: number;
  label: string;
}) {
  return (
    <Tip label={label}>
      <span
        aria-label={label}
        className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground tabular-nums"
      >
        <Icon aria-hidden className="size-3.5" />
        <span aria-hidden>{count}</span>
      </span>
    </Tip>
  );
}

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
  const avatarSrc = useAgentAvatarSrc();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const needle = query.trim().toLocaleLowerCase();
  const visible = employeesLast(agents).filter((agent) =>
    [agentDisplayName(agent), agent.agentId, agent.description ?? ""].some((text) =>
      text.toLocaleLowerCase().includes(needle),
    ),
  );
  const own = visible.filter((agent) => !isEmployee(agent));
  const employees = visible.filter(isEmployee);
  const pick = (agent: AgentSummary) => {
    onSelect(agent);
    setOpen(false);
  };
  const row = (agent: AgentSummary) => (
    <CommandItem
      key={agent.agentId}
      value={agent.agentId}
      data-checked={agent.agentId === selected?.agentId || undefined}
      onSelect={() => pick(agent)}
    >
      <AgentMark
        id={agent.agentId}
        name={agentDisplayName(agent)}
        src={avatarSrc(agent.agentId, machineId)}
        size="sm"
      />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{agentDisplayName(agent)}</span>
        {agent.description ? (
          <span className="block truncate text-xs text-muted-foreground">{agent.description}</span>
        ) : null}
        {(agent.employments ?? []).map((job) => (
          <span key={job.orgId} className="block truncate text-xs text-muted-foreground">
            {S.agent.employmentLine(job.orgName, job.title)}
          </span>
        ))}
      </span>
      <RowCount
        icon={BookOpenIcon}
        count={agent.skillCount}
        label={S.skills.skillCount(agent.skillCount)}
      />
      <RowCount
        icon={AnvilIcon}
        count={agent.workbenchCount ?? 0}
        label={S.workbenches.count(agent.workbenchCount ?? 0)}
      />
    </CommandItem>
  );
  return (
    <>
      <Tip label={S.chat.chooseAgent}>
        <Button
          variant="outline"
          size="sm"
          aria-label={S.chat.chooseAgent}
          aria-haspopup="dialog"
          className="max-w-full rounded-full"
          onClick={() => {
            setQuery("");
            setOpen(true);
          }}
        >
          {selected && (
            <AgentMark
              id={selected.agentId}
              name={agentDisplayName(selected)}
              src={avatarSrc(selected.agentId, machineId)}
              className="size-4"
            />
          )}
          <span className="min-w-0 truncate">
            {selected ? agentDisplayName(selected) : S.common.loading}
          </span>
        </Button>
      </Tip>
      <CommandDialog open={open} onOpenChange={setOpen} title={S.chat.chooseAgent}>
        {/* The list is filtered here (name, id and description), not by the command's own match. */}
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={S.workbenches.searchAgents}
            aria-label={S.workbenches.searchAgents}
          />
          <CommandList>
            <CommandEmpty>{agents.length === 0 ? empty : S.workbenches.noMatches}</CommandEmpty>
            {own.length > 0 && <CommandGroup>{own.map(row)}</CommandGroup>}
            {employees.length > 0 && (
              <CommandGroup heading={S.agent.employeesSection}>{employees.map(row)}</CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
