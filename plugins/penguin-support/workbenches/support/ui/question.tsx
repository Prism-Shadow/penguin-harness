import { useEffect, useState, type ReactNode } from "react";
import {
  Bubble,
  BubbleContent,
  Button,
  CopyButton,
  ElapsedTime,
  Markdown,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  MessageContent,
  MessageFooter,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  PromptInput,
  PromptInputBody,
  PromptInputDock,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  StatusIcon,
} from "@prismshadow/penguin-kit";
import { Header } from "./header.js";
import { LONGEST, Refused, useEstimate, when, type Draft, type View } from "./shared.js";
import { toldBy, useLive, type Ticket } from "./tickets.js";

/** An answer, its "[1](address)" links drawn as numbered sources. */
function Answer({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const urls: string[] = [];
  const cited = text.replace(/\[\d+\]\((https:[^)\s]+)\)/g, (_, url: string) => {
    if (!urls.includes(url)) urls.push(url);
    return `[${urls.indexOf(url) + 1}]`;
  });
  return (
    <Markdown
      streaming={streaming}
      citations={urls.map((url) => ({ url, title: url.replace(/^https:\/\/[^/]*\/?/, "") }))}
    >
      {cited}
    </Markdown>
  );
}

function Turn({
  own = false,
  footer,
  children,
}: {
  own?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Message align={own ? "end" : "start"}>
      <MessageContent className={own ? "items-end gap-1.5" : "gap-1.5"}>
        <Bubble variant={own ? "muted" : "ghost"} align={own ? "end" : "start"}>
          <BubbleContent className={own ? "whitespace-pre-wrap wrap-anywhere" : ""}>
            {children}
          </BubbleContent>
        </Bubble>
        {footer && <MessageFooter className="gap-1">{footer}</MessageFooter>}
      </MessageContent>
    </Message>
  );
}

export function Question({
  copy,
  language,
  store,
  go,
  ticket,
  draft,
  setDraft,
}: View & Draft & { ticket: Ticket }) {
  const [refused, setRefused] = useState<string | null>(null);
  const live = useLive(ticket, store.refresh);
  const running = ticket.status === "running";
  const resolved = ticket.status === "resolved";
  const estimate = useEstimate(running ? ticket.updatedAt : undefined, copy);
  const send = async (body: object) => {
    if (running) return false;
    setRefused(null);
    try {
      return (await store.send("/tickets/" + ticket.id, body)) !== null;
    } catch (error) {
      setRefused(toldBy(error, copy));
      return false;
    }
  };
  const stop = async () => {
    try {
      await live.stop?.();
    } catch (error) {
      setRefused(toldBy(error, copy));
    }
    await store.refresh();
  };
  const { unread } = ticket;
  useEffect(() => {
    // Seen here, so no row calls it new; should this fail, the row says so once more.
    if (unread) store.send("/tickets/" + ticket.id, { action: "read" }).catch(console.error);
  }, [unread, ticket.id]);

  return (
    <div className="flex h-full flex-col">
      <div className="mx-auto w-full max-w-3xl px-4 pt-4 in-data-title-row:hidden md:px-6">
        <Header
          row={{
            title: ticket.title || copy.newTicket,
            status:
              ticket.status === "failed" && ticket.stopped
                ? copy.stoppedStatus
                : copy[ticket.status],
            back: { id: "back", label: copy.allTickets, press: () => go("/") },
            buttons: resolved
              ? []
              : [
                  {
                    id: "resolve",
                    label: copy.resolve,
                    disabled: running || store.busy,
                    press: () => void send({ action: "resolve" }),
                  },
                ],
          }}
        />
      </div>
      <MessageScrollerProvider>
        <MessageScroller className="min-h-0 flex-1">
          <MessageScrollerViewport className="px-4 md:px-6">
            <MessageScrollerContent className="mx-auto w-full max-w-3xl py-6">
              {ticket.messages.map(({ role, text, at }, i) => (
                <MessageScrollerItem key={i} messageId={String(i)} scrollAnchor={role === "user"}>
                  <Turn
                    own={role === "user"}
                    footer={
                      <>
                        <time dateTime={at} className="text-xs text-muted-foreground">
                          {when(at, language)}
                        </time>
                        <CopyButton
                          value={text}
                          size="icon-xs"
                          aria-label={role === "user" ? copy.copyQuestion : copy.copyAnswer}
                        />
                      </>
                    }
                  >
                    {role === "user" ? text : <Answer text={text} />}
                  </Turn>
                </MessageScrollerItem>
              ))}
              {running && live.draft && (
                <MessageScrollerItem messageId="draft">
                  <Turn>
                    <Answer text={live.draft} streaming />
                  </Turn>
                </MessageScrollerItem>
              )}
              {running && (
                <MessageScrollerItem messageId="now">
                  <Marker role="status">
                    <MarkerIcon>
                      <StatusIcon status="running" />
                    </MarkerIcon>
                    <MarkerContent>
                      {live.activity ? copy.activity[live.activity] : copy.working}{" "}
                      <ElapsedTime startTime={ticket.updatedAt} format="clock" /> · {estimate}
                    </MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              )}
              {ticket.status === "failed" && (
                <MessageScrollerItem messageId="failed">
                  <Marker role="status">
                    <MarkerIcon>
                      <StatusIcon status={ticket.stopped ? "stopped" : "error"} />
                    </MarkerIcon>
                    <MarkerContent>
                      {ticket.stopped ? copy.stopped : ticket.error || copy.error}
                    </MarkerContent>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={store.busy}
                      onClick={() => void send({ action: "retry" })}
                    >
                      {copy.retry}
                    </Button>
                  </Marker>
                </MessageScrollerItem>
              )}
              {resolved && (
                <MessageScrollerItem messageId="resolved">
                  <Marker role="status">
                    <MarkerIcon>
                      <StatusIcon status="success" />
                    </MarkerIcon>
                    <MarkerContent>{copy.resolvedNote}</MarkerContent>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={store.busy}
                      onClick={() => void send({ action: "reopen" })}
                    >
                      {copy.reopen}
                    </Button>
                  </Marker>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <PromptInputDock className="px-4 pb-3 md:px-6">
        <div className="mx-auto max-w-3xl">
          <Refused>{refused}</Refused>
          <PromptInput
            variant="raised"
            inline
            onSubmit={async ({ text }) => {
              if (text.trim() && (await send({ text: text.trim() }))) setDraft("");
            }}
          >
            <PromptInputBody>
              <PromptInputTextarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                hints={[copy.followup]}
                aria-label={copy.followup}
                maxLength={LONGEST}
                readOnly={store.busy}
              />
            </PromptInputBody>
            <PromptInputFooter>
              <PromptInputTools />
              <PromptInputSubmit
                status={running ? "streaming" : store.busy ? "submitted" : "ready"}
                {...(running && (live.stop ? { onStop: stop } : { disabled: true }))}
              />
            </PromptInputFooter>
          </PromptInput>
        </div>
      </PromptInputDock>
    </div>
  );
}
