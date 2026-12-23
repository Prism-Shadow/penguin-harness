/**
 * A plugin's MCP servers on the Plugins page: the marks that say what stands between a server
 * and its tools, the detail dialog's section listing them, the body of the confirm a stdio
 * server asks for on install, and the Set up form that writes the vault values a server waits
 * for.
 *
 * State follows the house rule for status chrome: an icon in its tone, the sentence on hover,
 * no red text. A key is a vault value the server references and the Agent's vault lacks (the
 * server is skipped until it is set); the sign-in mark is an OAuth sign-in this version cannot
 * do; the terminal mark is a stdio server, with the exact command it runs on this server.
 *
 * Set up is the Project owner's (the vault's own rule): one masked field per missing key; a key
 * the vault already holds is named as set, not asked for, so the owner sees which values the
 * plugin's server will receive. Saving rewrites the vault with every existing key kept. The
 * values are a typed form: Save is live once one is filled in, closing with one filled in asks
 * first, and nothing closes the dialog while the write is in flight.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { VaultUpdateRequest } from "@prismshadow/penguin-library-agent/types";
import type {
  PluginItem,
  PluginMcpServerItem,
  PluginSetupKeyItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Link,
  PasswordInput,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { KeyRoundIcon, LogInIcon, PlugIcon, TerminalIcon, type LucideIcon } from "lucide-react";
import { toastSuccess, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import * as api from "@prismshadow/penguin-web/internal";
import { S, useLocale, localizedText, failureNode } from "@prismshadow/penguin-web/internal";
import { stdioServers } from "./plugin-status";
import { type DialogPresenceProps } from "@prismshadow/penguin-library-workspace/web/dialog-presence";

/** One mark: an icon in its tone, the sentence on hover and focus and as its accessible name. */
function Mark({
  icon: Icon,
  tone,
  sentence,
}: {
  icon: LucideIcon;
  tone: "warning" | "muted";
  sentence: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            role="img"
            tabIndex={0}
            aria-label={sentence}
            className="inline-flex shrink-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        <Icon
          aria-hidden
          className={`size-3.5 ${tone === "warning" ? "text-warning" : "text-muted-foreground"}`}
        />
      </TooltipTrigger>
      <TooltipContent className="max-w-80 break-words">{sentence}</TooltipContent>
    </Tooltip>
  );
}

/**
 * What stands between a server and its tools, as marks: the vault keys it waits for (with where
 * they are set, when `where` says), the sign-in it needs, and — for a stdio server — the command
 * it runs on this server. Nothing at all for a server that waits for nothing.
 */
export function McpServerMarks({
  keys,
  where,
  signIn,
  command,
}: {
  /** The keys, as the reader should see them (labels where the plugin gives them). */
  keys: readonly string[];
  /** Appended to the needs-setup sentence: where the values go, or who sets them. */
  where?: string;
  signIn: boolean;
  /** A stdio server's command line; absent for a remote one. */
  command?: string;
}) {
  if (keys.length === 0 && !signIn && command === undefined) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {keys.length > 0 && (
        <Mark
          icon={KeyRoundIcon}
          tone="warning"
          sentence={
            where === undefined
              ? S.plugins.mcpNeedsSetup([...keys])
              : `${S.plugins.mcpNeedsSetup([...keys])} · ${where}`
          }
        />
      )}
      {signIn && <Mark icon={LogInIcon} tone="warning" sentence={S.plugins.mcpSignIn} />}
      {command !== undefined && (
        <Mark icon={TerminalIcon} tone="muted" sentence={S.plugins.mcpRunsCommand(command)} />
      )}
    </span>
  );
}

/** A setup key as the reader sees it: its label in the UI language, else the key itself. */
export function setupKeyLabel(item: PluginSetupKeyItem, locale: "zh" | "en"): string {
  return item.label !== undefined ? localizedText(locale, item.label, item.labelZh) : item.key;
}

/** Every vault key a plugin's servers need, once each, in the order the servers name them (the first declaration's label wins). */
export function pluginSetupKeys(plugin: Pick<PluginItem, "mcpServers">): PluginSetupKeyItem[] {
  const keys: PluginSetupKeyItem[] = [];
  for (const server of plugin.mcpServers) {
    for (const item of server.setup) {
      if (!keys.some((k) => k.key === item.key)) keys.push(item);
    }
  }
  return keys;
}

/**
 * The detail dialog's section of a plugin's MCP servers, one fact row each: the plug glyph, the
 * server's name, its transport and its target (in full on hover), then its marks — what it
 * needs before it can connect, whether it needs a sign-in, the command a stdio server runs.
 */
export function PluginMcpSection({ servers }: { servers: readonly PluginMcpServerItem[] }) {
  const { locale } = useLocale();
  return (
    <Section className="mt-6">
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.plugins.detailMcpServers}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <ItemGroup>
          {servers.map((server) => (
            <Item key={server.name} size="sm" className="px-0">
              <ItemMedia variant="icon">
                <PlugIcon />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="font-mono">{server.name}</ItemTitle>
                <ItemDescription className="flex min-w-0 gap-2">
                  <span className="shrink-0 font-mono">{server.transport}</span>
                  {/* The target may be long: cut here, whole on hover and focus. */}
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <span
                          tabIndex={0}
                          className="min-w-0 truncate rounded-sm font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        />
                      }
                    >
                      {server.target}
                    </TooltipTrigger>
                    <TooltipContent className="max-w-96 break-all font-mono">
                      {server.target}
                    </TooltipContent>
                  </Tooltip>
                </ItemDescription>
              </ItemContent>
              {/* A server that waits for nothing has no marks, and so no end of the row to hold. */}
              {(server.setup.length > 0 || server.signIn || server.transport === "stdio") && (
                <ItemActions>
                  <McpServerMarks
                    keys={server.setup.map((item) => setupKeyLabel(item, locale))}
                    signIn={server.signIn}
                    {...(server.transport === "stdio" ? { command: server.target } : {})}
                  />
                </ItemActions>
              )}
            </Item>
          ))}
        </ItemGroup>
      </SectionContent>
    </Section>
  );
}

/**
 * What installing a plugin with a stdio server says before it runs: a lead line — the question,
 * when the confirm is this one's own (the compact confirm card renders no title, so the body
 * asks), or the plugin's title where several plugins are listed — then each stdio server with
 * the exact command it runs whenever a session of the Agent starts — on this server, or on the
 * machine the Agent lives on.
 */
export function StdioInstallBody({
  plugin,
  lead,
  machine,
}: {
  plugin: Pick<PluginItem, "mcpServers">;
  lead?: string;
  /** The machine the Agent lives on, where the command runs; undefined for this server. */
  machine?: string | undefined;
}) {
  return (
    <div className="space-y-2 text-sm">
      {lead !== undefined && <p className="font-medium">{lead}</p>}
      {stdioServers(plugin).map((server) => (
        <p key={server.name} className="break-words text-muted-foreground">
          {S.plugins.installStdioBody(server.name, server.target, machine)}
        </p>
      ))}
    </div>
  );
}

/**
 * What installing several plugins at once runs on this server — an update of every outdated
 * plugin, a new Agent's seed plugins: each plugin that carries a stdio server, under its title,
 * with the command each of those servers runs whenever a session of the Agent starts. Nothing
 * when none carries one.
 */
export function StdioDisclosure({
  plugins,
  className = "",
  machine,
}: {
  plugins: ReadonlyArray<Pick<PluginItem, "name" | "title" | "titleZh" | "mcpServers">>;
  /** Spacing from what precedes it; nothing is rendered, spacing included, when no plugin runs a command. */
  className?: string;
  /** The machine the Agents live on, where the commands run; undefined for this server. */
  machine?: string | undefined;
}) {
  const { locale } = useLocale();
  const running = plugins.filter((plugin) => stdioServers(plugin).length > 0);
  if (running.length === 0) return null;
  return (
    <div className={`space-y-3 ${className}`}>
      {running.map((plugin) => (
        <StdioInstallBody
          key={plugin.name}
          plugin={plugin}
          lead={localizedText(locale, plugin.title || plugin.name, plugin.titleZh)}
          machine={machine}
        />
      ))}
    </div>
  );
}

/**
 * The vault the Set up form writes: every key the vault holds, kept as it is (an entry without
 * a value keeps its value), with each key given a value set to it — a new key added, an existing
 * one replaced. A key left empty is not written.
 */
export function setUpVaultEntries(
  existing: readonly string[],
  values: Readonly<Record<string, string>>,
): VaultUpdateRequest["entries"] {
  const given = Object.entries(values).filter(([, value]) => value !== "");
  return [
    ...existing.map((key) => {
      const value = values[key];
      return value !== undefined && value !== "" ? { key, value } : { key };
    }),
    ...given.filter(([key]) => !existing.includes(key)).map(([key, value]) => ({ key, value })),
  ];
}

/** Whether a setup help is a link to open, rather than a sentence to read. */
const isLink = (help: string) => /^https?:\/\//i.test(help);

/** The values Save writes: the keys given one, as typed (an emptied field writes nothing). */
const givenValues = (values: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ""));

/**
 * The Set up form (Project owner): one masked field per key the plugin's servers wait for on
 * this Agent; a key the vault already holds is named as set. Saving re-reads the vault's keys and
 * writes them back with the new values (see setUpVaultEntries), then `onSaved` refreshes the
 * Agent's servers. Mount it only while it is open: its draft starts empty with every mount.
 */
export function McpSetUpModal({
  open = true,
  onOpenChangeComplete,
  projectId,
  agentId,
  machineId = null,
  agentName,
  title,
  plugin,
  onClose,
  onSaved,
}: {
  projectId: string;
  agentId: string;
  /** The machine the Agent lives on, whose vault this writes; null for this server. */
  machineId?: string | null;
  agentName: string;
  /** What the dialogs call the plugin (its card's title). */
  title: string;
  plugin: Pick<PluginItem, "mcpServers">;
  onClose: () => void;
  onSaved: () => void;
} & DialogPresenceProps) {
  const { locale } = useLocale();
  const keys = pluginSetupKeys(plugin);
  /** The vault's key names (never a value), once read. */
  const [present, setPresent] = useState<ReadonlySet<string> | null>(null);
  const form = useFormDraft<Record<string, string>>({}, { normalize: givenValues });
  const values = form.draft;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });

  useEffect(() => {
    let cancelled = false;
    api.getVault(projectId, agentId, machineId).then(
      (res) => !cancelled && setPresent(new Set(res.entries.map((entry) => entry.key))),
      (e: unknown) =>
        !cancelled && setError(failureNode(e, { what: "an Agent's vault could not be read" })),
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, agentId, machineId]);

  const save = async () => {
    if (!form.dirty || busy) return;
    setBusy(true);
    setError(null);
    try {
      // Read again right before writing: a key added since the form opened is kept too.
      const fresh = await api.getVault(projectId, agentId, machineId);
      await api.putVault(
        projectId,
        agentId,
        {
          entries: setUpVaultEntries(
            fresh.entries.map((entry) => entry.key),
            values,
          ),
        },
        machineId,
      );
      toastSuccess(S.agent.savedTakesEffect);
      onSaved();
      onClose();
    } catch (e) {
      setError(failureNode(e, { what: "a plugin's set-up could not be saved" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChangeComplete={onOpenChangeComplete}
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.plugins.setUpTitle(title, agentName)}</DialogTitle>
          <DialogDescription>{S.plugins.setUpDesc}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <FieldGroup className="gap-4">
            {present === null && error === null && <Skeleton className="h-16 w-full" />}
            {present !== null &&
              keys.map((item) =>
                present.has(item.key) ? (
                  <p key={item.key} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-mono text-foreground">{item.key}</span>
                    <KeySetNote />
                  </p>
                ) : (
                  <SetupKeyField
                    key={item.key}
                    item={item}
                    label={setupKeyLabel(item, locale)}
                    value={values[item.key] ?? ""}
                    onChange={(value) => form.patch({ [item.key]: value })}
                  />
                ),
              )}
            {error !== null && <p className="text-xs text-destructive">{error}</p>}
          </FieldGroup>
          <DialogFooter className="mt-2">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || !form.dirty}>
              {busy && <Spinner />}
              {S.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "Set", with why the key is not asked for (the value is kept, never shown) on hover and focus. */
function KeySetNote() {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className="rounded-sm text-muted-foreground underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        {S.plugins.setUpKeySet}
      </TooltipTrigger>
      <TooltipContent className="max-w-72">{S.plugins.setUpKeySetHint}</TooltipContent>
    </Tooltip>
  );
}

/** One masked field for a key the vault lacks: its label, its help as a hint or a link. */
function SetupKeyField({
  item,
  label,
  value,
  onChange,
}: {
  item: PluginSetupKeyItem;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const hint = item.help !== undefined && !isLink(item.help) ? item.help : undefined;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <PasswordInput
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono"
        placeholder={item.key}
        autoComplete="off"
        {...(hint !== undefined ? { "aria-describedby": `${id}-hint` } : {})}
      />
      {hint !== undefined && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
      {item.help !== undefined && isLink(item.help) && (
        <Link href={item.help} variant="standalone" external className="text-xs">
          {S.plugins.setUpHelpLink}
        </Link>
      )}
    </Field>
  );
}
