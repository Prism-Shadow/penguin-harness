/**
 * The permission in the row under the message box: the level's shield and name, and the menu that
 * changes it. The menu lists the server's presets, each a sandbox mode, a network level and an
 * approval mode; with the server's sandbox off, the approval modes alone. One the server can't or
 * won't enforce here is grey, with the reason.
 *
 * A pick changes this Session's own three values in one save. The preset isn't stored: the button
 * is named after the first one that matches, else "custom".
 */
import { useId, useState, type ComponentType } from "react";
import {
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldHalfIcon,
  ShieldIcon,
  ShieldOffIcon,
  ShieldQuestionIcon,
} from "lucide-react";
import type {
  ApprovalMode,
  SessionSandbox,
  SessionSandboxPreset,
} from "@prismshadow/penguin-server/api";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PromptInputDetailsHint,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  S,
  approvalModePick,
  firstUnavailableBackend,
  localizedText,
  matchPreset,
  menuRowLevel,
  permissionLevel,
  permissionMenu,
  presetBlock,
  presetEffects,
  presetPick,
  presetsOf,
  readOnlyApprovalGuidance,
  requestSettings,
  sandboxSwitchOff,
  useAuth,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import type {
  PermissionLevel,
  PermissionPick,
  PresetBlock,
} from "@prismshadow/penguin-web/internal";

/** Another shield for each level, so that it reads without its colour. */
const LEVEL_ICON: Record<PermissionLevel, ComponentType<{ className?: string }>> = {
  all: ShieldAlertIcon,
  partial: ShieldHalfIcon,
  "read-only": ShieldCheckIcon,
  off: ShieldOffIcon,
};
const LEVEL_INK: Record<PermissionLevel, string> = {
  all: "text-warning-mark",
  partial: "text-warning-mark",
  "read-only": "text-success",
  off: "text-muted-foreground",
};

function LevelIcon({ level, className }: { level: PermissionLevel; className?: string }) {
  const Icon = LEVEL_ICON[level];
  return <Icon className={cn(LEVEL_INK[level], className)} />;
}

/** One row: the level it sets, its name, and under it what it stops or why it can't be had. */
function Choice({
  value,
  label,
  level,
  onPick,
  hint,
  unavailable,
  hintId,
}: {
  value: string;
  label: string;
  level: PermissionLevel;
  onPick: () => void;
  hint: string | null;
  /** In short why it can't be had; the hint says it whole. */
  unavailable?: string | undefined;
  hintId: string;
}) {
  return (
    <DropdownMenuRadioItem
      value={value}
      disabled={unavailable !== undefined}
      closeOnClick={false}
      onClick={onPick}
      {...(hint !== null ? { className: "items-start", "aria-describedby": hintId } : {})}
    >
      <LevelIcon level={level} />
      {hint === null ? (
        label
      ) : (
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium">
            {label}
            {unavailable !== undefined && (
              <span className="ml-2 text-xs font-normal text-muted-foreground">{unavailable}</span>
            )}
          </span>
          <span id={hintId} className="text-xs text-muted-foreground">
            {hint}
          </span>
        </span>
      )}
    </DropdownMenuRadioItem>
  );
}

export function PermissionSelect({
  approvalMode: savedApprovalMode,
  approvalModes,
  sandbox: savedSandbox,
  onChange,
  disabled,
  direction = "up",
  machineId,
  onReadAgain,
}: {
  /** Null while it is not known: the button then shows no level and opens nothing. */
  approvalMode: ApprovalMode | null;
  /** The modes the Session may be given: a preset with another one is not offered. */
  approvalModes: readonly ApprovalMode[];
  sandbox: SessionSandbox;
  /** The pick stays on screen until the returned promise settles. */
  onChange: (pick: PermissionPick) => void | Promise<unknown>;
  /** One pick is being saved. The button isn't dimmed for it: that would flicker. */
  disabled: boolean;
  direction?: "up" | "down";
  /** Whose sandbox settings More… opens. */
  machineId: string | null;
  /** Given once reading the level failed: a press reads it again. */
  onReadAgain?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  // Shown at once. When the save is over, what is saved stands: the old level after a refusal.
  const [pending, setPending] = useState<PermissionPick | null>(null);
  const approvalMode = pending?.approvalMode ?? savedApprovalMode;
  const sandbox: SessionSandbox = { ...savedSandbox, ...pending?.sandbox };
  const isAdmin = useAuth().user?.isAdmin === true;
  const { locale } = useLocale();
  const P = S.chat.permission;
  const nameOf = (p: SessionSandboxPreset) => localizedText(locale, p.name, p.nameZh);
  const presets = presetsOf(sandbox);
  const current = approvalMode === null ? null : matchPreset(presets, approvalMode, sandbox);
  const failed = firstUnavailableBackend(sandbox);
  const inUse = sandbox.backendsInUse?.join(", ");
  /** Why a preset can't be had here, whole and in short. */
  const blockText = (block: PresetBlock): [string, string] => {
    if (block === "above-ceiling") return [P.aboveCeiling, P.adminOnly];
    if (block === "no-backend") return [P.noBackend, P.notInstalled];
    if (block === "unavailable" && failed !== null)
      return [P.backendUnavailable(failed.name, failed.reason), P.notAvailable];
    if (block === "local-unsupported") return [P.localUnsupported, P.unsupported];
    if (block === "mask-unsupported") return [P.maskUnsupported(inUse), P.unsupported];
    return [P.noNetworkUnsupported(inUse), P.unsupported];
  };
  /** How "approve read-only" treats shell commands under a policy, where that matters. */
  const readOnlyHintOf = (
    mode: ApprovalMode | null,
    policy: SessionSandbox,
    named: SessionSandboxPreset | null = current,
  ): string | null => {
    const g = readOnlyApprovalGuidance(mode, policy, { approvalModes, isAdmin, current: named });
    if (g === null) return null;
    if (g.kind === "pick-preset")
      return P.readOnlyPickPresetHint(nameOf(g.preset), g.reopensNetwork);
    if (g.kind === "admin-enable-sandbox")
      return P.readOnlyAdminEnableHint(nameOf(g.preset), g.reopensNetwork);
    return P.readOnlyApprovalRule;
  };
  const hintOf = (p: SessionSandboxPreset): string => {
    const { mode, network } = p;
    const readOnly = readOnlyHintOf(p.approvalMode, { ...sandbox, mode, network }, p);
    if (readOnly !== null) return readOnly;
    const { blocks } = presetEffects(p);
    return blocks.length === 0
      ? P.blocksNothing
      : P.blocksLine(blocks.map((e) => P.effects[e] ?? e));
  };
  const baseId = useId();
  const triggerHintId = `${baseId}-ro-trigger`;
  const level = approvalMode === null ? null : permissionLevel(approvalMode, sandbox);
  const readOnlyHint = readOnlyHintOf(approvalMode, sandbox);
  const switchOff = sandboxSwitchOff(sandbox);
  const modeName = (mode: ApprovalMode) => S.chat.approvalModeNames[mode] ?? mode;
  const levelName =
    approvalMode === null
      ? onReadAgain !== undefined
        ? P.unread
        : P.reading
      : switchOff
        ? modeName(approvalMode)
        : current !== null
          ? nameOf(current)
          : P.custom;
  const summary =
    approvalMode === null
      ? null
      : [
          `${P.fs}: ${P.fsModes[sandbox.mode] ?? sandbox.mode}`,
          `${P.network}: ${P.networkModes[sandbox.network] ?? sandbox.network}`,
          `${P.approval}: ${modeName(approvalMode)}`,
        ].join(" · ");
  /** What is in force already only closes the menu. */
  const save = (next: PermissionPick, inForce: boolean) => {
    setOpen(false);
    if (inForce) return;
    setPending(next);
    const saved = onChange(next);
    if (saved instanceof Promise) void saved.finally(() => setPending(null));
    else setPending(null);
  };
  const reading = level === null && onReadAgain === undefined;
  const inert = disabled || level === null;
  const trigger = `${P.label}: ${levelName}`;
  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          if (next && level === null) onReadAgain?.();
          if (next && inert) return;
          setOpen(next);
        }}
      >
        <Tooltip open={tipOpen && !open} onOpenChange={setTipOpen}>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={trigger}
                    {...(summary !== null ? { "aria-description": summary } : {})}
                    {...(readOnlyHint !== null ? { "aria-describedby": triggerHintId } : {})}
                    aria-disabled={disabled || reading || undefined}
                    aria-busy={reading || undefined}
                    {...(level !== null ? { "data-level": level } : {})}
                  />
                }
              />
            }
          >
            {reading ? (
              <ShieldIcon className="text-muted-foreground opacity-50" />
            ) : level === null ? (
              <ShieldQuestionIcon className="text-foreground" />
            ) : (
              <LevelIcon level={level} />
            )}
            <span data-leave="3" className="max-w-40 truncate">
              {levelName}
            </span>
          </TooltipTrigger>
          <PromptInputDetailsHint>
            <span className="shrink-0">{`${P.label}${locale === "en" ? ": " : "："}${levelName}`}</span>
            {readOnlyHint !== null && <span className="text-background/70">{readOnlyHint}</span>}
          </PromptInputDetailsHint>
        </Tooltip>
        <DropdownMenuContent
          side={direction === "up" ? "top" : "bottom"}
          align="start"
          aria-label={P.label}
          className="w-80"
        >
          <DropdownMenuRadioGroup
            value={
              switchOff ? (approvalMode ?? "") : current !== null ? `preset:${current.id}` : ""
            }
          >
            {/* What the presets can't show of the settings. */}
            {sandbox.advanced === true && !switchOff && (
              <Tooltip>
                <TooltipTrigger render={<DropdownMenuLabel />}>{P.advancedActive}</TooltipTrigger>
                <TooltipContent side="right" className="max-w-72">
                  {P.advancedHint}
                </TooltipContent>
              </Tooltip>
            )}
            {readOnlyHint !== null && (
              <Tooltip>
                <TooltipTrigger render={<DropdownMenuLabel />}>
                  {P.readOnlyApprovalNote}
                </TooltipTrigger>
                <TooltipContent side="right" className="max-w-72">
                  {readOnlyHint}
                </TooltipContent>
              </Tooltip>
            )}
            {permissionMenu(sandbox, approvalModes, current).map((row, idx) => {
              const hintId = `${baseId}-row-${idx}`;
              const level = menuRowLevel(row, sandbox);
              if (row.kind === "approval")
                return (
                  <Choice
                    key={row.mode}
                    value={row.mode}
                    label={modeName(row.mode)}
                    level={level}
                    hint={readOnlyHintOf(row.mode, sandbox)}
                    hintId={hintId}
                    onPick={() => save(approvalModePick(row.mode), row.mode === approvalMode)}
                  />
                );
              const p = row.preset;
              const block = presetBlock(sandbox, p, { isAdmin, current });
              const [why, inShort] = block === null ? [hintOf(p)] : blockText(block);
              return (
                <Choice
                  key={p.id}
                  value={`preset:${p.id}`}
                  label={nameOf(p)}
                  level={level}
                  hint={why}
                  hintId={hintId}
                  unavailable={inShort}
                  onPick={() => save(presetPick(p), current?.id === p.id)}
                />
              );
            })}
          </DropdownMenuRadioGroup>
          {isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  requestSettings({ section: "access", machine: machineId });
                }}
              >
                <SettingsIcon className="text-muted-foreground" />
                <span>{P.more}</span>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {readOnlyHint !== null && (
        <span id={triggerHintId} className="sr-only">
          {readOnlyHint}
        </span>
      )}
    </>
  );
}
