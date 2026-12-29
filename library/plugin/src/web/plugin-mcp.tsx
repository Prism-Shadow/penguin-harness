/**
 * A plugin's MCP servers: what each waits for, the command a stdio one runs, and the Set up form
 * for missing keys, the Project owner's. Saving keeps every other key in the vault.
 */
import { useEffect, useId, useState, type ReactNode } from "react";
import type { VaultUpdateRequest } from "@prismshadow/penguin-library-agent/types";
import type {
  PluginItem,
  PluginMcpServerItem,
  PluginSetupKeyItem,
} from "@prismshadow/penguin-library-plugin/types";
import {
  Hinted,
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
  toast,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit";
import { KeyRoundIcon, LogInIcon, PlugIcon, TerminalIcon, type LucideIcon } from "lucide-react";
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
    <Hinted mark hint={sentence}>
      <Icon
        aria-hidden
        className={`size-3.5 ${tone === "warning" ? "text-warning-mark" : "text-muted-foreground"}`}
      />
    </Hinted>
  );
}

/** Missing keys, a sign-in, and the command a stdio server runs; nothing for a ready one. */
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

/** A row for each: name, transport, target and marks. */
export function PluginMcpSection({ servers }: { servers: readonly PluginMcpServerItem[] }) {
  const { locale } = useLocale();
  return (
    <Section className="mt-6">
      <SectionHeader>
        <SectionTitle render={<h3 />}>{S.plugins.detailMcpServers}</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <ItemGroup flush>
          {servers.map((server) => (
            <Item key={server.name} size="sm">
              <ItemMedia variant="icon">
                <PlugIcon />
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle className="font-mono">{server.name}</ItemTitle>
                <ItemDescription className="flex min-w-0 gap-2">
                  <span className="shrink-0 font-mono">{server.transport}</span>
                  {/* The target may be long: cut here, whole on hover and focus. */}
                  <Hinted hint={server.target} className="min-w-0 truncate font-mono">
                    {server.target}
                  </Hinted>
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

/** The exact command of each stdio server, and the server it runs on. */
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

/** The same for several plugins at once; nothing when none has one. */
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

/** Every key it holds stays; one without a value keeps the value it has. */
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

/** Reads the vault's keys again before writing. Mount it only while it is open. */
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
      toast.success(S.agent.savedTakesEffect);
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
    <Hinted dotted hint={S.plugins.setUpKeySetHint}>
      {S.plugins.setUpKeySet}
    </Hinted>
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
