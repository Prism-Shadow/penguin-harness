/**
 * The security page's rule list: one page of the rules at a time, each a row of the kit's
 * permission-rule list — what a hit does (refuse, or ask first), the rule's name, its regular
 * expression and its description, then the owner's switch, edit and delete.
 *
 * A rule whose pattern the server cannot compile carries a warning mark after its name and a
 * line giving the engine's reason: a stored one the server's read reports (the matcher skips it,
 * so it guards nothing), or a draft one the last save was refused over.
 *
 * What is shown is a slice of the draft the section holds: turning a page changes what is on
 * screen and nothing else, so an unsaved edit on one page is still there after visiting another.
 */
import type { ReactNode } from "react";
import type { CommandPolicyRuleDto } from "@prismshadow/penguin-library-machine/contract";
import {
  Badge,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  PermissionRule,
  PermissionRuleActions,
  PermissionRuleEffect,
  PermissionRuleList,
  PermissionRuleMeta,
  PermissionRulePattern,
  Switch,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { PencilIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { IconAction } from "@prismshadow/penguin-library-setting/web/settings-kit";
import { S } from "@prismshadow/penguin-web/internal";

/** Rules on one page of the table. */
export const RULES_PER_PAGE = 10;

/** How many pages `count` rules take; an empty list is one (empty) page. */
export function pageCountOf(count: number): number {
  return Math.max(1, Math.ceil(count / RULES_PER_PAGE));
}

/** The page the rule at `index` is on. */
export function pageOf(index: number): number {
  return Math.floor(index / RULES_PER_PAGE);
}

/** A rule the server refused to store, by identity in the draft, with the engine's reason. */
export interface RejectedRule {
  rule: CommandPolicyRuleDto;
  reason: string;
}

export function RuleTable({
  rules,
  page,
  isOwner,
  locked,
  editing,
  editor,
  rejected,
  onToggle,
  onEdit,
  onDelete,
}: {
  /** The whole draft list; the table shows `page` of it. */
  rules: CommandPolicyRuleDto[];
  page: number;
  isOwner: boolean;
  /** Every control off: a save in flight, or the policy switched off. */
  locked: boolean;
  /** The row being edited, "new" while the add form is open, null when idle. */
  editing: number | "new" | null;
  /** The editor that takes the place of the row at `index` while it is edited. */
  editor: (index: number) => ReactNode;
  rejected: RejectedRule | null;
  onToggle: (index: number, enabled: boolean) => void;
  onEdit: (index: number) => void;
  onDelete: (index: number) => void;
}) {
  const start = page * RULES_PER_PAGE;
  const shown = rules.slice(start, start + RULES_PER_PAGE);
  return (
    <PermissionRuleList aria-label={S.project.commandPolicyRules}>
      {shown.map((r, k) => {
        const i = start + k;
        if (editing === i) return <li key={`edit-${i}`}>{editor(i)}</li>;
        // What is wrong with the row's pattern, if anything: the reason the last save was
        // refused over this draft rule, or the server's own read of a stored one it cannot
        // compile (which matching skips). Either way the row says so in a line of its own.
        const problem =
          rejected?.rule === r
            ? S.project.commandPolicyPatternRejectedHint(rejected.reason)
            : r.patternError !== undefined
              ? S.project.commandPolicyRuleSkipped(r.patternError)
              : null;
        const asks = r.action === "ask";
        return (
          <PermissionRule
            key={`${r.name}-${i}`}
            effect={asks ? "ask" : "deny"}
            data-enabled={r.enabled}
            className={r.enabled ? undefined : "opacity-60"}
          >
            {asks ? (
              // "Asks first" is a word on the row; what it means is on hover.
              <Tooltip>
                <TooltipTrigger render={<PermissionRuleEffect tabIndex={0} />}>
                  {S.project.commandPolicyAskPill}
                </TooltipTrigger>
                <TooltipContent>{S.project.commandPolicyAskPillHint}</TooltipContent>
              </Tooltip>
            ) : (
              <PermissionRuleEffect>{S.project.commandPolicyActionDeny}</PermissionRuleEffect>
            )}
            <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium">{r.name}</span>
                {problem !== null && (
                  <Badge
                    variant="warning"
                    role="img"
                    aria-label={S.project.commandPolicyPatternMark}
                    className="px-1"
                  >
                    <TriangleAlertIcon aria-hidden="true" />
                  </Badge>
                )}
              </div>
              <PermissionRulePattern>{r.pattern}</PermissionRulePattern>
              {r.description !== undefined && (
                <PermissionRuleMeta>{r.description}</PermissionRuleMeta>
              )}
              {problem !== null && (
                <PermissionRuleMeta className="text-destructive">{problem}</PermissionRuleMeta>
              )}
            </div>
            <PermissionRuleActions>
              <Switch
                size="sm"
                checked={r.enabled}
                aria-label={S.project.commandPolicyRuleSwitch(r.name)}
                disabled={!isOwner || locked}
                onCheckedChange={(v) => onToggle(i, v)}
              />
              {isOwner && (
                <>
                  <IconAction
                    label={S.project.commandPolicyEditRuleNamed(r.name)}
                    disabled={locked || editing !== null}
                    onClick={() => onEdit(i)}
                  >
                    <PencilIcon />
                  </IconAction>
                  <IconAction
                    label={S.project.commandPolicyDeleteRuleNamed(r.name)}
                    disabled={locked || editing !== null}
                    onClick={() => onDelete(i)}
                  >
                    <Trash2Icon />
                  </IconAction>
                </>
              )}
            </PermissionRuleActions>
          </PermissionRule>
        );
      })}
    </PermissionRuleList>
  );
}

/**
 * The list's page steps: back, the page as a number the reader can type over ("2 / 5"),
 * forward. Both steps rest at their end of the list, and everything rests while `disabled` (a
 * rule editor is open on this page).
 */
export function RulePager({
  page,
  pageCount,
  onChange,
  disabled = false,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}) {
  return (
    <Pagination className="justify-start">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            text=""
            size="icon-sm"
            aria-label={S.common.previousPage}
            // kit-native: the kit's Pagination steps render a button for pages held in state
            render={<button type="button" />}
            disabled={disabled || page <= 0}
            onClick={() => onChange(page - 1)}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationPageField
            page={page + 1}
            pageCount={pageCount}
            disabled={disabled}
            onPageChange={(next) => onChange(next - 1)}
          />
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            text=""
            size="icon-sm"
            aria-label={S.common.nextPage}
            // kit-native: the kit's Pagination steps render a button for pages held in state
            render={<button type="button" />}
            disabled={disabled || page >= pageCount - 1}
            onClick={() => onChange(page + 1)}
          />
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}
