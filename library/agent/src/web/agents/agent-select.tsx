/**
 * A searchable Agent chooser, in the row under the message box (the kit's `PromptInputDetails`):
 * the chosen Agent's mark and name, opening a command list of the
 * Agents — searched by name, id and description, an organization's employees grouped last —
 * where a click or Enter on a row commits the pick and closes it. Escape clears the search first,
 * then closes it without a pick, as a press outside does. A row is the avatar, the name, up to
 * two lines of the description, and one muted line of what the Agent holds, in words and only
 * where there is something to count. Hovering a row's text shows its whole description and
 * employment lines.
 */
import { useState, type ReactNode } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { BotIcon } from "lucide-react";
import {
  AgentAvatar,
  Button,
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  PromptInputDetailsHint,
  Tooltip,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import {
  useAgentAvatarSrc,
  S,
  agentDisplayName,
  employeesLast,
  isEmployee,
} from "@prismshadow/penguin-web/internal";
import { Tip } from "./kit-parts";

/** What an Agent holds, in words, leaving out what it has none of. */
function holdings(agent: AgentSummary): string[] {
  const parts: string[] = [];
  if (agent.skillCount > 0) parts.push(S.skills.skillCount(agent.skillCount));
  const workbenches = agent.workbenchCount ?? 0;
  if (workbenches > 0) parts.push(S.workbenches.count(workbenches));
  return parts;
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
  loading = false,
  machineId = null,
}: {
  agents: AgentSummary[];
  selected: AgentSummary | null;
  onSelect: (agent: AgentSummary) => void;
  /** Said when there are no Agents: why, with 「[报告问题]」 when they could not be read. */
  empty: ReactNode;
  /** The Agents are still being asked for, so having none picked is no choice of the reader's yet. */
  loading?: boolean;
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
  const row = (agent: AgentSummary) => {
    const held = holdings(agent);
    return (
      <CommandItem
        key={agent.agentId}
        value={agent.agentId}
        data-checked={agent.agentId === selected?.agentId || undefined}
        onSelect={() => pick(agent)}
      >
        <AgentAvatar id={agent.agentId} src={avatarSrc(agent.agentId, machineId)} size="sm" />
        {/* The description takes the row's width, two lines at most; hovering shows all of it. */}
        <Tip label={rowHint(agent)}>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="block truncate">{agentDisplayName(agent)}</span>
            {agent.description ? (
              <span className="line-clamp-2 text-xs text-muted-foreground">
                {agent.description}
              </span>
            ) : null}
            {(agent.employments ?? []).map((job) => (
              <span key={job.orgId} className="block truncate text-xs text-muted-foreground">
                {S.agent.employmentLine(job.orgName, job.title)}
              </span>
            ))}
            {held.length > 0 && (
              <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                {held.map((words) => (
                  <span key={words} data-agent-holding="">
                    {words}
                  </span>
                ))}
              </span>
            )}
          </span>
        </Tip>
      </CommandItem>
    );
  };
  const words = selected
    ? agentDisplayName(selected)
    : loading
      ? S.common.loading
      : S.chat.chooseAgent;
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              // The name starts with the words on the pill, so saying them reaches it (WCAG 2.5.3).
              aria-label={selected || loading ? S.chat.agentPillName(words) : S.chat.chooseAgent}
              aria-haspopup="dialog"
              onClick={() => {
                setQuery("");
                setOpen(true);
              }}
            >
              {/* While none is picked a plain mark holds the place: a narrow row drops the words. */}
              {selected ? (
                <AgentAvatar
                  id={selected.agentId}
                  src={avatarSrc(selected.agentId, machineId)}
                  size={16}
                />
              ) : (
                <BotIcon />
              )}
              <span data-leave="2" className="max-w-40 truncate">
                {words}
              </span>
            </Button>
          }
        />
        <PromptInputDetailsHint>
          {selected && <span className="wrap-anywhere">{words}</span>}
          <span className={selected ? "shrink-0 text-background/70" : undefined}>
            {S.chat.chooseAgent}
          </span>
        </PromptInputDetailsHint>
      </Tooltip>
      <CommandDialog open={open} onOpenChange={setOpen} title={S.chat.chooseAgent}>
        {/* The list is filtered here (name, id and description), not by the command's own match. */}
        <Command shouldFilter={false}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            onKeyDown={(event) => {
              // The first Escape clears the search; the next one closes the picker.
              if (event.key === "Escape" && query !== "" && !event.nativeEvent.isComposing) {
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
