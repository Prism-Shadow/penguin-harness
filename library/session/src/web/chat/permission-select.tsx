/**
 * The composer's permission button: an icon-only kit button like the + button, wearing Lucide's
 * shield icon for the level (see lib/permission-level.ts) — a different icon per level, coloured
 * by it, so the level never depends on colour alone. The menu lists the server's sandbox presets
 * that are in the menu — each a named mode, network level and approval mode, its name led by the
 * shield of the level it sets, so a row shows beforehand the mark the button takes once it is
 * picked — and, for an administrator, More…, which opens Settings on the Agent sandbox page, where
 * the presets are renamed, remapped and put in or out of the menu, and where the full settings
 * stay.
 *
 * A pick edits the Session's own policy and approval mode in one save: a Session keeps the
 * policy it was created with, so the Settings page only decides what NEW Sessions start from.
 * The Session stores the three values, never the preset: the button names it by the first row
 * matching them, and says custom when none does. A preset this server cannot enforce is greyed
 * out rather than hidden, marked with why — with no sandbox backend installed, every preset
 * that confines. So is, for a non-admin, a preset wider than the server's sandbox settings
 * (`aboveCeiling`), which the server would refuse: marked admin-only, unless it is the current one.
 *
 * With the server's Sandbox switch off, new Sessions start unconfined and the menu lists the
 * approval modes alone (permissionMenu), each led by its level's shield the same way; a pick
 * changes only the approval mode.
 *
 * The menu offers only presets whose approval mode is among the modes the composer passes in
 * (see approval-mode.ts): an organization's Session is not offered an `always-ask` preset unless
 * it is the current one.
 *
 * Popup direction depends on context: the draft card has room below and opens downward; the
 * chat input docked at the bottom of the screen opens upward.
 */
import { useId, useState, type ComponentType } from "react";
import {
  EllipsisIcon,
  SettingsIcon,
  ShieldAlertIcon,
  ShieldCheckIcon,
  ShieldHalfIcon,
  ShieldOffIcon,
} from "lucide-react";
import type {
  ApprovalMode,
  SessionSandbox,
  SessionSandboxPreset,
} from "@prismshadow/penguin-server/api";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  PromptInputButton,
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
  sandboxSwitchOff,
  useAuth,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { SettingsDialog } from "@prismshadow/penguin-web/internal-hub";
import type {
  PermissionLevel,
  PermissionPick,
  PresetBlock,
  ReadOnlyApprovalGuidance,
} from "@prismshadow/penguin-web/internal";

/**
 * One shield per level, so the level reads without colour: the exclamation (all), the half
 * (partial), the check (read-only) and the struck-through shield (off). Anything that may write
 * unasked is the warning hue, read-only the success hue, off recedes (lib/permission-level.ts).
 */
const LEVEL_ICON: Record<PermissionLevel, ComponentType<{ className?: string }>> = {
  all: ShieldAlertIcon,
  partial: ShieldHalfIcon,
  "read-only": ShieldCheckIcon,
  off: ShieldOffIcon,
};
const LEVEL_INK: Record<PermissionLevel, string> = {
  all: "text-warning",
  partial: "text-warning",
  "read-only": "text-success",
  off: "text-muted-foreground",
};

/**
 * A level's shield in the level's tone: the button's mark, and the mark ahead of each row's name.
 * Not decorative — the shape and the tone are the level, which the row's name does not say.
 */
function LevelIcon({ level, className }: { level: PermissionLevel; className?: string }) {
  const Icon = LEVEL_ICON[level];
  return <Icon className={cn(LEVEL_INK[level], className)} />;
}

/**
 * One preset row: the shield of the level it sets, its name, and a check when it is the
 * Session's level. Its one line says what it blocks; an unenforceable one stays listed, greyed
 * out, with a short note and the reason in place of that line.
 */
function Choice({
  value,
  label,
  level,
  onPick,
  hint,
  unavailable,
  note,
  hintId,
}: {
  value: string;
  label: string;
  level: PermissionLevel;
  onPick: () => void;
  hint: string;
  unavailable: boolean;
  note?: string;
  /** The id of the row's one line, which describes the row to a screen reader. */
  hintId: string;
}) {
  // As the kit's permission-modes pattern: each mode says what it still asks about, in the row.
  return (
    <DropdownMenuRadioItem
      value={value}
      disabled={unavailable}
      closeOnClick={false}
      onClick={onPick}
      aria-describedby={hintId}
      className="items-start"
    >
      <LevelIcon level={level} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">
          {label}
          {unavailable && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {note ?? S.chat.permission.unsupported}
            </span>
          )}
        </span>
        <span id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </span>
      </span>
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
}: {
  /**
   * Null while it is not known yet — a draft whose server has not answered: the button draws no
   * level and stays shut until it is, rather than show a mode another server would start with.
   */
  approvalMode: ApprovalMode | null;
  /**
   * The approval modes the Session may be given, in order (`approvalModeChoices`): a preset
   * holding any other is not offered, unless it is the current one.
   */
  approvalModes: readonly ApprovalMode[];
  sandbox: SessionSandbox;
  /** Saves a preset's three values together; a returned promise keeps the pick on screen until it settles. */
  onChange: (pick: PermissionPick) => void | Promise<unknown>;
  /** Blocks a second pick while one saves; deliberately NOT drawn dimmed (that read as a flicker). */
  disabled: boolean;
  direction?: "up" | "down";
  /** The machine whose Sandbox settings More… opens (null = this server). */
  machineId: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  // The pick shows the moment it is made: waiting for the server's row would draw the old
  // level, then the new one — the flicker. When the save settles the saved values take over
  // (on a refusal those are the old ones, and the toast says why).
  const [pending, setPending] = useState<PermissionPick | null>(null);
  const approvalMode = pending?.approvalMode ?? savedApprovalMode;
  const sandbox: SessionSandbox = { ...savedSandbox, ...pending?.sandbox };
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The Agent sandbox page is an administrator's alone.
  const isAdmin = useAuth().user?.isAdmin === true;
  const { locale } = useLocale();
  const P = S.chat.permission;
  const nameOf = (p: SessionSandboxPreset) => localizedText(locale, p.name, p.nameZh);
  const presets = presetsOf(sandbox);
  const current = approvalMode === null ? null : matchPreset(presets, approvalMode, sandbox);
  // A preset this server cannot enforce stays listed, greyed out, saying why — with no backend
  // mounted, every preset that confines: not installed, or enabled but failing its check, with
  // the first such backend's reason.
  const failed = firstUnavailableBackend(sandbox);
  const inUse = sandbox.backendsInUse?.join(", ");
  const blockText = (block: PresetBlock): { reason: string; note?: string } =>
    block === "above-ceiling"
      ? { reason: P.aboveCeiling, note: P.adminOnly }
      : block === "no-backend"
        ? { reason: P.noBackend, note: P.notInstalled }
        : block === "unavailable" && failed !== null
          ? { reason: P.backendUnavailable(failed.name, failed.reason), note: P.notAvailable }
          : {
              reason:
                block === "local-unsupported"
                  ? P.localUnsupported
                  : block === "mask-unsupported"
                    ? P.maskUnsupported(inUse)
                    : P.noNetworkUnsupported(inUse),
            };
  // How Approve read-only treats shell commands, where it matters: which preset lets a read-only
  // command run unasked, or that an administrator has to enable the sandbox first.
  const formatReadOnlyHint = (g: ReadOnlyApprovalGuidance | null): string | null => {
    if (g === null) return null;
    if (g.kind === "pick-preset") {
      return P.readOnlyPickPresetHint(nameOf(g.preset), g.reopensNetwork);
    }
    if (g.kind === "admin-enable-sandbox") {
      return P.readOnlyAdminEnableHint(nameOf(g.preset), g.reopensNetwork);
    }
    return P.readOnlyApprovalRule;
  };
  // One line per row, as the kit's permission-modes pattern: what the preset stops, or, where
  // this machine cannot enforce it, why, or how its Approve read-only treats shell commands.
  // What it allows is the name's to say.
  const hintOf = (p: SessionSandboxPreset, block: PresetBlock | null) => {
    if (block !== null) return blockText(block).reason;
    const presetReadOnlyHint = formatReadOnlyHint(
      readOnlyApprovalGuidance(
        p.approvalMode,
        { ...sandbox, mode: p.mode, network: p.network },
        { approvalModes, isAdmin, current: p },
      ),
    );
    if (presetReadOnlyHint !== null) return presetReadOnlyHint;
    const { blocks } = presetEffects(p);
    return blocks.length === 0
      ? P.blocksNothing
      : P.blocksLine(blocks.map((e) => P.effects[e] ?? e));
  };
  const baseId = useId();
  const triggerHintId = `${baseId}-ro-trigger`;
  const level = approvalMode === null ? null : permissionLevel(approvalMode, sandbox);
  const readOnlyHint = formatReadOnlyHint(
    readOnlyApprovalGuidance(approvalMode, sandbox, { approvalModes, isAdmin, current }),
  );
  // With the Sandbox switch off the menu is the approval modes, so the button names the mode.
  const switchOff = sandboxSwitchOff(sandbox);
  const levelName =
    approvalMode === null
      ? "…"
      : switchOff
        ? (S.chat.approvalModeNames[approvalMode] ?? approvalMode)
        : current !== null
          ? nameOf(current)
          : P.custom;
  const summary =
    approvalMode === null
      ? null
      : [
          `${P.fs}: ${P.fsModes[sandbox.mode] ?? sandbox.mode}`,
          `${P.network}: ${P.networkModes[sandbox.network] ?? sandbox.network}`,
          `${P.approval}: ${S.chat.approvalModeNames[approvalMode] ?? approvalMode}`,
        ].join(" · ");
  const pick = (p: SessionSandboxPreset) => {
    if (current?.id === p.id) {
      setOpen(false);
      return;
    }
    save(presetPick(p));
  };
  // Switch off: only the approval mode changes; the pick carries no policy (see PermissionPick).
  const pickMode = (mode: ApprovalMode) => {
    if (mode === approvalMode) {
      setOpen(false);
      return;
    }
    save(approvalModePick(mode));
  };
  const save = (next: PermissionPick) => {
    setOpen(false);
    setPending(next);
    const saved = onChange(next);
    if (saved instanceof Promise) void saved.finally(() => setPending(null));
    else setPending(null);
  };
  const inert = disabled || level === null;
  const trigger = `${P.label}: ${levelName}`;
  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(next) => {
          // Blocks a second pick while one saves, and stays shut while the level is unknown —
          // without dimming the button, which read as a flicker.
          if (next && inert) return;
          setOpen(next);
        }}
      >
        <Tooltip open={tipOpen && !open} onOpenChange={setTipOpen}>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={
                  <PromptInputButton
                    aria-label={trigger}
                    // Where the name is hidden, the button is a square, as the icon buttons
                    // beside it. Where it shows, the chip is the first to give way in a tight
                    // row (its name truncates, whole in the tooltip), so the model's name beside
                    // it stays whole; it never gets narrower than that square.
                    // Squared, it clips the name fading out past the icon (as the kit's pills).
                    className="min-w-8 shrink @max-[47rem]/prompt-input:relative @max-[47rem]/prompt-input:w-8 @max-[47rem]/prompt-input:justify-center @max-[47rem]/prompt-input:overflow-clip @max-[47rem]/prompt-input:px-0"
                    // What the level holds, for a screen reader without the hover tip.
                    {...(summary !== null ? { "aria-description": summary } : {})}
                    {...(readOnlyHint !== null ? { "aria-describedby": triggerHintId } : {})}
                    aria-disabled={inert || undefined}
                    {...(level !== null ? { "data-level": level } : {})}
                  />
                }
              />
            }
          >
            {/* A new level swaps the icon at once: a pick is frequent and often from the
                keyboard, and the name beside it already says what changed. Unknown, the button
                holds the thinking picker's "…", in no level's tone. */}
            {level === null ? (
              <EllipsisIcon className="text-muted-foreground" />
            ) : (
              <LevelIcon level={level} />
            )}
            {/* The mode by name where the composer has room, as the pattern's trigger. It
                leaves the row at once on a narrowing composer, so the icon centres, and fades
                out past it; it fades back in as the composer widens (`motion-fit`). */}
            {level !== null && (
              <span
                className="block max-w-36 min-w-0 truncate motion-fit @max-[47rem]/prompt-input:absolute @max-[47rem]/prompt-input:start-[calc(50%+--spacing(3))] @max-[47rem]/prompt-input:hidden @max-[47rem]/prompt-input:opacity-0"
                aria-hidden
              >
                {levelName}
              </span>
            )}
          </TooltipTrigger>
          <TooltipContent className="whitespace-pre-line">
            {[`${P.label}${locale === "en" ? ": " : "："}${levelName}`, summary, readOnlyHint]
              .filter((line) => line !== null)
              .join("\n")}
          </TooltipContent>
        </Tooltip>
        {/* A row's name does not widen the panel past its widest row; the floor keeps the
            longest built-in row whole in Chinese: its shield, the Workspace Write name, an
            "Admin only" note and the check. */}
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
            {/* The notes head the group they qualify (a menu label lives in a group). */}
            {/* The two views say the same policy: what the presets cannot show is flagged here. */}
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
                <TooltipTrigger render={<DropdownMenuLabel />}>{P.readOnlyApprovalNote}</TooltipTrigger>
                <TooltipContent side="right" className="max-w-72">
                  {readOnlyHint}
                </TooltipContent>
              </Tooltip>
            )}
            {permissionMenu(sandbox, approvalModes, current).map((row, idx) => {
              const rowHintId = `${baseId}-row-${idx}`;
              if (row.kind === "approval") {
                // Approve read-only says in the row how it treats shell commands here.
                const rowHint = formatReadOnlyHint(
                  readOnlyApprovalGuidance(row.mode, sandbox, { approvalModes, isAdmin, current }),
                );
                return (
                  <DropdownMenuRadioItem
                    key={row.mode}
                    value={row.mode}
                    closeOnClick={false}
                    onClick={() => pickMode(row.mode)}
                    {...(rowHint !== null
                      ? { className: "items-start", "aria-describedby": rowHintId }
                      : {})}
                  >
                    <LevelIcon level={menuRowLevel(row, sandbox)} />
                    {rowHint === null ? (
                      (S.chat.approvalModeNames[row.mode] ?? row.mode)
                    ) : (
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="font-medium">
                          {S.chat.approvalModeNames[row.mode] ?? row.mode}
                        </span>
                        <span id={rowHintId} className="text-xs text-muted-foreground">
                          {rowHint}
                        </span>
                      </span>
                    )}
                  </DropdownMenuRadioItem>
                );
              }
              const p = row.preset;
              const block = presetBlock(sandbox, p, { isAdmin, current });
              return (
                <Choice
                  key={p.id}
                  value={`preset:${p.id}`}
                  label={nameOf(p)}
                  level={menuRowLevel(row, sandbox)}
                  hint={hintOf(p, block)}
                  hintId={rowHintId}
                  unavailable={block !== null}
                  {...(block !== null && blockText(block).note !== undefined
                    ? { note: blockText(block).note }
                    : {})}
                  onPick={() => pick(p)}
                />
              );
            })}
          </DropdownMenuRadioGroup>
          {isAdmin && (
            <>
              <DropdownMenuSeparator />
              {/* More…: the presets table and the full settings (masked paths, the temp
                directory, the backends) are on Settings' Agent sandbox page. */}
              <DropdownMenuItem
                onClick={() => {
                  setOpen(false);
                  setSettingsOpen(true);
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
      {isAdmin && (
        <SettingsDialog
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          section="sandbox"
          pluginMachine={machineId}
        />
      )}
    </>
  );
}
