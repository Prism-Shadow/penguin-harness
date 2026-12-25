/**
 * The body of every "Create with AI" surface: who does the work, the prompt box, clickable
 * examples that fill it, and — when the surface appends a fixed instruction tail — a folded
 * preview of the full prompt with a copy button, so a novice sees exactly what is sent and an
 * expert can take it elsewhere. Controlled and embeddable: AiCreateModal wraps it in a dialog, a
 * page may inline it. It sends nothing itself.
 */
import { useLayoutEffect, useRef, type ReactElement, type ReactNode } from "react";

import type { AgentSummary } from "@prismshadow/penguin-server/api";
import {
  AppIcon,
  CopyButton,
  FieldError,
  Fold,
  FoldContent,
  FoldTrigger,
  Item,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S, agentDisplayName, isConversationAgent } from "@prismshadow/penguin-web/internal";
import { composeAiPrompt } from "./ai-create-prompt";

export interface AiExample {
  /** Names it among its surface's examples. */
  key: string;
  label: string;
  /** One muted line under the label. */
  description?: string;
  /**
   * What it wears: a drawing of the app icon set by its name, or the icon of the thing it is about
   * (a plugin, a model service). The set's `idea/<key>` when omitted.
   */
  icon?: string | ReactElement;
  /** Replaces the draft when the example is clicked. */
  prompt: string;
}

export interface AiCreatePanelProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Rendered above everything else — a fold or a short lead. */
  intro?: ReactNode;
  examples: AiExample[];
  /** The surface's fixed instruction tail, joined after the draft (composeAiPrompt) and previewed in the fold. */
  tail?: string;
  /** Null until they are read: the panel says who does the work, or that nobody can, once it knows. */
  agents: readonly AgentSummary[] | null;
  /** Said in that line's place when they could not be read. */
  agentsFailed?: ReactNode;
  agentId: string | null;
  onAgentChange?: (agentId: string) => void;
  /** Offer a picker beside the "done by" line instead of a fixed agent; needs onAgentChange. */
  allowAgentChoice?: boolean;
  /**
   * Replaces the "done by <agent> in a new conversation" lead line — for a surface that sends
   * somewhere else, such as into the conversation on screen; null renders no lead line at all.
   */
  byLine?: string | null;
  disabled?: boolean;
  /** What is wrong with the draft, said under the prompt box (the box marks itself invalid). */
  error?: ReactNode;
}

/** Minimum height of the prompt box, in rows; it grows with its content beyond that. */
const MIN_ROWS = 6;

/**
 * The folded preview of what is actually sent, with a copy button. Shown wherever a surface
 * appends a fixed tail to the draft — this panel, and the dialogs that collect the tail's
 * parameters in a form of their own instead.
 */
export function PromptFold({ text }: { text: string }) {
  return (
    <Fold>
      <FoldTrigger size="xs">{S.aiCreate.fullPrompt}</FoldTrigger>
      <FoldContent keepMounted className="relative pt-1">
        <pre className="max-h-48 overflow-auto rounded-lg border bg-muted/40 p-2 pe-9 font-sans text-xs leading-relaxed whitespace-pre-wrap text-foreground">
          {text}
        </pre>
        <Tooltip>
          <TooltipTrigger
            render={
              <CopyButton
                value={text}
                aria-label={S.aiCreate.copyPrompt}
                size="icon-xs"
                className="absolute end-1.5 top-2.5"
              />
            }
          />
          <TooltipContent>{S.aiCreate.copyPrompt}</TooltipContent>
        </Tooltip>
      </FoldContent>
    </Fold>
  );
}

export function AiCreatePanel({
  value,
  onChange,
  placeholder,
  intro,
  examples,
  tail,
  agents: listed,
  agentsFailed,
  agentId,
  onAgentChange,
  allowAgentChoice,
  byLine,
  disabled,
  error,
}: AiCreatePanelProps) {
  const agents = listed ?? [];
  const agent = agents.find((a) => a.agentId === agentId) ?? null;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // The height follows the rendered value — a seeded draft on mount, typing, an example click —
  // measured after the commit, as the composer sizes its own box. The border is added back
  // because scrollHeight measures the content box while the box is sized border-box.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [value]);
  const fullPrompt = tail !== undefined && tail.trim() !== "" ? composeAiPrompt(value, tail) : null;
  const picker = allowAgentChoice && onAgentChange !== undefined && agents.length > 0;

  return (
    <div className="space-y-3">
      {intro !== undefined && <div className="text-sm text-muted-foreground">{intro}</div>}

      {agentsFailed ? (
        agentsFailed
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {byLine !== undefined ? (
            byLine !== null && <span>{byLine}</span>
          ) : agent !== null ? (
            <span>{S.aiCreate.byAgent(agentDisplayName(agent))}</span>
          ) : listed?.length === 0 ? (
            <span className="text-foreground">{S.aiCreate.noAgent}</span>
          ) : listed === null ? (
            // The line's place, so that nothing moves when it comes.
            <span aria-hidden>{"\u00a0"}</span>
          ) : null}
          {picker && (
            <div className="ms-auto w-44">
              <Select
                items={agents
                  .filter(isConversationAgent)
                  .map((a) => ({ value: a.agentId, label: agentDisplayName(a) }))}
                value={agentId ?? ""}
                disabled={disabled}
                onValueChange={(next) => {
                  if (next) onAgentChange(next);
                }}
              >
                <SelectTrigger size="sm" className="w-full" aria-label={S.aiCreate.chooseAgent}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {agents.filter(isConversationAgent).map((a) => (
                    <SelectItem key={a.agentId} value={a.agentId}>
                      {agentDisplayName(a)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}

      <Textarea
        ref={textareaRef}
        rows={MIN_ROWS}
        value={value}
        placeholder={placeholder ?? S.aiCreate.placeholder}
        aria-label={S.aiCreate.promptLabel}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        className="max-h-[40vh] resize-none"
        onChange={(e) => onChange(e.target.value)}
      />
      <FieldError>{error}</FieldError>

      <AiExamples examples={examples} value={value} onChange={onChange} disabled={disabled} />

      {fullPrompt !== null && <PromptFold text={fullPrompt} />}
    </div>
  );
}

/** The same source choices in create and import dialogs; a click fills the editable draft. */
export function AiExamples({
  examples,
  value,
  onChange,
  disabled,
}: Pick<AiCreatePanelProps, "examples" | "value" | "onChange" | "disabled">) {
  if (examples.length === 0) return null;
  return (
    <div>
      <div className="mb-1.5 text-sm font-medium">{S.aiCreate.examplesTitle}</div>
      {/* Two columns from the dialog's width; an odd last card takes the whole row, so none is
          left alone beside a gap. */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:[&>:last-child:nth-child(odd)]:col-span-2">
        {examples.map((ex) => {
          // Selected while the draft still IS the example; the first edit unselects it.
          const selected = value === ex.prompt;
          return (
            <Item
              key={ex.key}
              variant="outline"
              size="xs"
              className={cn(
                "min-w-0 flex-nowrap text-start disabled:pointer-events-none disabled:opacity-50",
                selected ? "border-foreground bg-accent" : "hover:bg-muted",
              )}
              render={
                <button
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => onChange(ex.prompt)}
                />
              }
            >
              <ItemMedia className="self-center">
                {typeof ex.icon === "object" ? (
                  ex.icon
                ) : (
                  <AppIcon app={ex.icon ?? `idea/${ex.key}`} size={32} />
                )}
              </ItemMedia>
              <ItemContent className="min-w-0 gap-0">
                <ItemTitle className="block truncate">{ex.label}</ItemTitle>
                {ex.description !== undefined && (
                  <ItemDescription className="line-clamp-2">{ex.description}</ItemDescription>
                )}
              </ItemContent>
            </Item>
          );
        })}
      </div>
    </div>
  );
}
