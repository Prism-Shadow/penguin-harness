/**
 * An Agent's conversations, last active first: the row the Agent's own page shows a few of, and the
 * part that lists them all, a page at a time.
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Spinner } from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatRelativeShort,
  rememberSessionMachine,
  toastApiError,
  useAgentLocation,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import {
  SettingsBlock,
  SettingsCard,
  SettingsLinkRow,
  SettingsRow,
} from "@prismshadow/penguin-library-setting/web/settings-kit";

export type Conversation = Awaited<ReturnType<typeof api.listSessions>>["sessions"][number];

const PAGE = 30;

/**
 * Whether anything was ever sent in it. Without a message a conversation has no title either: a list
 * of them would say "New chat" row after row.
 */
export const hasMessages = (session: Conversation): boolean =>
  session.hasTrace || session.status !== "idle";

/** The person's own conversations with the Agent that are not archived, below `before` when given. */
export async function readConversations(
  projectId: string,
  agentId: string,
  machineId: string | null,
  limit: number,
  before?: Conversation,
): Promise<Conversation[]> {
  const { sessions } = await api.listSessions(
    projectId,
    agentId,
    {
      limit,
      order: "activity",
      category: "active",
      ...(before !== undefined
        ? { before: { lastActiveAt: before.lastActiveAt, sessionId: before.sessionId } }
        : {}),
    },
    machineId,
  );
  // A conversation's address names no machine: opening one asks the server remembered for its id.
  for (const session of sessions) rememberSessionMachine(session.sessionId, machineId);
  return sessions;
}

export function ConversationRow({ session }: { session: Conversation }) {
  const { locale } = useLocale();
  return (
    <SettingsLinkRow
      chevron
      label={session.title ?? S.chat.defaultSessionTitle}
      value={formatRelativeShort(session.lastActiveAt, locale)}
      to={`/chat/${encodeURIComponent(session.sessionId)}`}
    />
  );
}

export function AgentConversations({ projectId, agentId }: { projectId: string; agentId: string }) {
  const T = S.agent.home;
  const machineId = useAgentLocation();
  const [rows, setRows] = useState<Conversation[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);

  const read = useCallback(
    async (after: Conversation[]) => {
      setBusy(true);
      try {
        const page = await readConversations(projectId, agentId, machineId, PAGE, after.at(-1));
        setRows([...after, ...page]);
        setMore(page.length === PAGE);
      } catch (e) {
        toastApiError(e);
        setMore(true);
      } finally {
        setBusy(false);
      }
    },
    [projectId, agentId, machineId],
  );
  useEffect(() => {
    void read([]);
  }, [read]);

  return (
    <SettingsCard>
      {rows?.filter(hasMessages).map((session) => (
        <ConversationRow key={session.sessionId} session={session} />
      ))}
      {rows?.some(hasMessages) === false && !more && <SettingsRow label={T.noConversations} />}
      {(more || rows === null) && (
        <SettingsBlock>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void read(rows ?? [])}>
            {busy && <Spinner />}
            {T.moreConversations}
          </Button>
        </SettingsBlock>
      )}
    </SettingsCard>
  );
}
