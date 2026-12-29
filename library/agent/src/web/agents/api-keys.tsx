/** An Agent's API keys: each by its prefix, a new one's secret shown once, keyless access last. */
import type { KeyboardEvent } from "react";
import type { AgentApiKeyInfo } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Button,
  CopyButton,
  Field,
  FieldError,
  FieldLabel,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Spinner,
  useFieldReturnFocus,
} from "@prismshadow/penguin-kit";
import { PlusIcon } from "lucide-react";
import { KeyRoundIcon } from "kubai-icons-react/line";
import * as api from "@prismshadow/penguin-web/internal";
import {
  formatDateTime,
  S,
  ThingMenu,
  ThingMenuButton,
  deleteEntry,
} from "@prismshadow/penguin-web/internal";
import {
  SettingsBlock,
  SettingsCard,
  SettingsRow,
  SettingsSwitchRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";
import { Tip } from "./kit-parts";
import { memoryDate } from "./memory-date";
import type { ApiTabViewProps } from "./api-tab";
/**
 * A just-created key's secret, the one time it is on screen: an alert in the warning tone that
 * stays until Done, the secret in mono with its copy button.
 */
export function OneTimeKey({ secret, onDone }: { secret: string; onDone: () => void }) {
  return (
    <Alert variant="warning">
      <KeyRoundIcon aria-hidden />
      <AlertTitle>{S.agent.apiKeyShownOnce}</AlertTitle>
      <AlertDescription className="flex items-start gap-1">
        <span className="min-w-0 flex-1 font-mono break-all text-foreground">{secret}</span>
        <Tip label={S.agent.apiCopySecret}>
          <CopyButton value={secret} size="icon-xs" aria-label={S.agent.apiCopySecret} />
        </Tip>
      </AlertDescription>
      <AlertAction>
        <Button size="sm" onClick={onDone}>
          {S.agent.apiKeyDone}
        </Button>
      </AlertAction>
    </Alert>
  );
}

/** What happened to a key and on which day; the exact time is its hint. */
function KeyDay({
  at,
  say,
  locale,
}: {
  at: string;
  say: (day: string) => string;
  locale: "zh" | "en";
}) {
  return (
    <Tip label={formatDateTime(at)}>
      <time dateTime={at} className="whitespace-nowrap">
        {say(memoryDate({ modifiedAt: at }, locale) ?? at)}
      </time>
    </Tip>
  );
}

/**
 * One key: its name, and under it the prefix it is told apart by, when it was made and when
 * it was last used. The owner's row ends in its menu, which holds Delete.
 */
function KeyRow({
  record,
  locale,
  canDelete,
  onDelete,
}: {
  record: AgentApiKeyInfo;
  locale: "zh" | "en";
  canDelete: boolean;
  onDelete: (record: AgentApiKeyInfo) => void;
}) {
  return (
    <ThingMenu
      getItems={() =>
        canDelete ? [deleteEntry(() => onDelete(record), S.agent.apiDeleteKey)] : []
      }
      render={<Item data-testid="api-key" size="sm" />}
    >
      <ItemContent className="min-w-0">
        <ItemTitle className="font-normal">{record.name}</ItemTitle>
        <ItemDescription>
          <span className="font-mono">{record.prefix}…</span>
          {S.todo.listSeparator}
          <KeyDay at={record.createdAt} say={S.agent.apiKeyCreated} locale={locale} />
          {S.todo.listSeparator}
          {record.lastUsedAt === null ? (
            S.agent.apiKeyNever
          ) : (
            <KeyDay at={record.lastUsedAt} say={S.agent.apiKeyUsed} locale={locale} />
          )}
        </ItemDescription>
      </ItemContent>
      {canDelete && (
        <ItemActions>
          <ThingMenuButton label={S.agent.actionsFor(record.name)} />
        </ItemActions>
      )}
    </ThingMenu>
  );
}

/** The key's name has the place of the "New key" button, which has the focus again after it. */
function BackToNewKey() {
  useFieldReturnFocus();
  return null;
}

export function ApiKeys(p: ApiTabViewProps) {
  const nameTyped = (p.draftName ?? "").trim() !== "";
  const draftId = `api-key-name-${p.agentRef}`;
  const onDraftKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.stopPropagation();
      p.onCancelKey();
    }
  };
  return (
    <SettingsCard
      title={S.agent.apiKeys}
      action={
        p.isOwner && (
          <Button
            size="sm"
            variant="outline"
            disabled={p.busy || p.draftName !== null}
            onClick={p.onStartKey}
          >
            <PlusIcon data-icon="inline-start" aria-hidden />
            {S.agent.apiNewKey}
          </Button>
        )
      }
    >
      {p.settings.keys.length === 0 && <SettingsRow label={S.agent.apiKeysEmpty} />}
      {p.settings.keys.map((record) => (
        <KeyRow
          key={record.keyId}
          record={record}
          locale={p.locale}
          canDelete={p.isOwner}
          onDelete={p.onDeleteKey}
        />
      ))}
      {p.secret !== null && (
        <SettingsBlock>
          <OneTimeKey secret={p.secret} onDone={p.onSecretDone} />
        </SettingsBlock>
      )}
      {p.draftName !== null && (
        // A one-field form: Create (or Enter) once a name is typed, Cancel or Esc drops it.
        <SettingsBlock>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (nameTyped && !p.busy) p.onCreateKey();
            }}
          >
            <BackToNewKey />
            <Field data-invalid={p.draftError ? true : undefined}>
              <FieldLabel htmlFor={draftId}>{S.agent.apiKeyName}</FieldLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={draftId}
                  className="min-w-0 flex-1 sm:max-w-xs"
                  value={p.draftName}
                  maxLength={64}
                  aria-invalid={p.draftError ? true : undefined}
                  autoFocus
                  onChange={(e) => p.onDraftName(e.target.value)}
                  onKeyDown={onDraftKey}
                />
                <Button size="sm" type="submit" disabled={!nameTyped || p.busy}>
                  {p.busy && <Spinner data-icon="inline-start" />}
                  {S.common.create}
                </Button>
                <Button size="sm" variant="ghost" onClick={p.onCancelKey}>
                  {S.common.cancel}
                </Button>
              </div>
              <FieldError>{p.draftError}</FieldError>
            </Field>
          </form>
        </SettingsBlock>
      )}
      <SettingsSwitchRow
        label={S.agent.apiOpen}
        description={S.agent.apiOpenHint}
        checked={p.settings.open}
        onChange={p.onToggleOpen}
        disabled={!p.isOwner || p.busy}
      />
    </SettingsCard>
  );
}
