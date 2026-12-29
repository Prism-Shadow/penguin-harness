import { useLayoutEffect, useRef, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  AgentAvatar,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Spinner,
  Truncate,
} from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { employeesLast, isEmployee } from "@prismshadow/penguin-web/internal-hub";

import { filterAgents } from "../agent-handoff";

/**
 * Agent candidate panel for the `/agent` switch picker, on the kit's Command (search, scroll,
 * keyboard navigation, the current entry checked). The row is the Agent avatar (the same identity
 * tile the draft Agent picker uses), the agentId in the code face — the id is what identifies an
 * Agent everywhere else in the app — and the display name after it when it differs. The
 * conversation's own Agent is checked like the model list marks the session's model; picking it
 * is still a real action (a fresh conversation with the same Agent), not a no-op. The
 * organizations' employees come last, in a group of their own (agent-employment.ts).
 */
export function AgentMenuList({
  agents,
  currentAgentId,
  onPick,
  avatarSrc,
  onDismiss,
}: {
  agents: AgentSummary[];
  /** Each Agent's own picture (lib/agent-avatar.ts), on the machine the list lives on. */
  avatarSrc: (agentId: string) => string | undefined;
  /** The Agent this conversation already belongs to (checked); undefined while it is unknown. */
  currentAgentId?: string;
  onPick: (agent: AgentSummary) => void;
  /** Escape, or focus leaving the picker: back to the text body, nothing staged. */
  onDismiss: () => void;
}) {
  const [query, setQuery] = useState("");
  const listed = employeesLast(filterAgents(agents, query));
  const own = listed.filter((a) => !isEmployee(a));
  const employees = listed.filter((a) => isEmployee(a));
  const row = (a: AgentSummary) => (
    <CommandItem
      key={a.agentId}
      value={a.agentId}
      data-checked={a.agentId === currentAgentId}
      onSelect={() => onPick(a)}
    >
      <AgentAvatar
        id={a.agentId}
        size={16}
        className="shrink-0 rounded"
        src={avatarSrc(a.agentId)}
      />
      <span className="shrink-0 font-mono text-xs">{a.agentId}</span>
      {a.name && a.name !== a.agentId && (
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{a.name}</span>
      )}
    </CommandItem>
  );
  return (
    // The list is filtered here (agentId or display name), not by cmdk's own fuzzy match.
    <Command
      shouldFilter={false}
      label={S.chat.switchAgentTitle}
      // Inline in the composer's header band, so no popup ring: the kit Command's own look.
      className="h-auto"
      onKeyDown={(e) => {
        // An input method's own Escape puts back what it was composing, and the list stays.
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          onDismiss();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onDismiss();
      }}
    >
      <CommandInput
        autoFocus
        value={query}
        onValueChange={setQuery}
        placeholder={S.chat.agentSearchPlaceholder}
      />
      <CommandList className="max-h-72">
        <CommandEmpty>{S.chat.agentsNoMatch}</CommandEmpty>
        {own.length > 0 && <CommandGroup>{own.map(row)}</CommandGroup>}
        {employees.length > 0 && (
          <CommandGroup heading={S.agent.employeesSection}>{employees.map(row)}</CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

/**
 * The slash list, inline in the composer's header band over the text body: the kit's Command,
 * driven from the text body — the arrows move the highlight, Enter or Tab runs it, Escape puts
 * it away — so focus never leaves what is being typed. Commands in the code face, what each does
 * muted after it.
 */
export function SlashList({
  items,
  active,
  onActiveChange,
  onRun,
}: {
  items: readonly { command: string; description: string; busy?: boolean; failed?: boolean }[];
  active: number;
  onActiveChange: (index: number) => void;
  onRun: (index: number) => void;
}) {
  const lit = items[active]?.command ?? "";
  const listRef = useRef<HTMLDivElement>(null);
  const pointedRef = useRef("");
  // The list follows the keys, and stays where it is under a pointer.
  useLayoutEffect(() => {
    if (lit === pointedRef.current) return;
    pointedRef.current = "";
    const rows = listRef.current?.querySelectorAll('[data-slot="command-item"]');
    rows?.[active]?.scrollIntoView?.({ block: "nearest" });
  }, [lit, active]);
  return (
    <Command
      shouldFilter={false}
      value={lit}
      onValueChange={(value) => {
        const i = items.findIndex((item) => item.command === value);
        if (i < 0) return;
        pointedRef.current = value;
        onActiveChange(i);
      }}
      // Inline in the composer's header band, so no popup ring: the kit Command's own look.
      className="h-auto"
    >
      {/* The room at its foot keeps the lit row clear of the fade there. */}
      <CommandList ref={listRef} aria-label={S.chat.slashHint} className="max-h-64 scroll-pb-6">
        {items.map((item, i) => (
          <CommandItem
            key={item.command}
            value={item.command}
            // Keep focus in the text body.
            onMouseDown={(e) => e.preventDefault()}
            onSelect={() => onRun(i)}
            aria-busy={item.busy || undefined}
            indicator={false}
          >
            <span className="shrink-0 font-mono text-xs">{item.command}</span>
            {item.failed && <TriangleAlertIcon aria-hidden="true" />}
            <Truncate className="min-w-0 flex-1 text-xs text-muted-foreground">
              {item.failed ? S.chat.commandListFailed : item.description}
            </Truncate>
            {item.busy && (
              <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Spinner aria-hidden="true" />
                {S.common.loading}
              </span>
            )}
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}
