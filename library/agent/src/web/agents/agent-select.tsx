/**
 * A searchable Agent chooser: a pill naming the chosen Agent, opening a command list of the
 * Agents — searched by name, id and description, an organization's employees grouped last —
 * where a click or Enter on a row commits the pick and closes it. Escape clears the search first,
 * then closes it without a pick, as a press outside does. Hovering a row's text shows its whole
 * description and employment lines, which the row cuts to one line each.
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

/**
 * A row's whole text for its hover hint — the name, the full description and every employment
 * line — or null when the row has only its name, which the search box and the pill already say.
 */
function rowHint(agent: AgentSummary): ReactNode {
  const employments = agent.employments ?? [];
  if (!agent.description && employments.length === 0) return null;
  return (
    <span className="flex max-w-80 flex-col gap-1">
      <span className="font-medium">{agentDisplayName(agent)}</span>
      {agent.description ? <span>{agent.description}</span> : null}
      {employments.map((job) => (
        <span key={job.orgId}>{S.agent.employmentLine(job.orgName, job.title)}</span>
      ))}
    </span>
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
      {/* Each line is cut to the row; hovering the text shows all of it. */}
      <Tip label={rowHint(agent)}>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{agentDisplayName(agent)}</span>
          {agent.description ? (
            <span className="block truncate text-xs text-muted-foreground">
              {agent.description}
            </span>
          ) : null}
          {(agent.employments ?? []).map((job) => (
            <span key={job.orgId} className="block truncate text-xs text-muted-foreground">
              {S.agent.employmentLine(job.orgName, job.title)}
            </span>
          ))}
        </span>
      </Tip>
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
          // The name starts with the words on the pill, so saying them reaches it (WCAG 2.5.3).
          aria-label={
            selected ? S.chat.agentPillName(agentDisplayName(selected)) : S.chat.chooseAgent
          }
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
            onKeyDown={(event) => {
              // The first Escape clears the search; the next one closes the picker.
              if (event.key === "Escape" && query !== "") {
                event.preventDefault();
                event.stopPropagation();
                setQuery("");
              }
            }}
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
