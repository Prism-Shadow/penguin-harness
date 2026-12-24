import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRightIcon, GlobeIcon } from "lucide-react";
import {
  AppTitleRow,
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
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit";
import { LONGEST, Refused, useEstimate, when, type Draft, type View } from "./shared.js";
import type { Strings } from "./strings.js";
import { toldBy, useLive, type Ticket } from "./tickets.js";

/** What an address leads to: a file with its lines, or a page by its path. */
function placeOf(url: string): string {
  const [, file, from, to] =
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:blob|tree)\/[^/]+\/([^#?]+)(?:#L(\d+)(?:-L(\d+))?)?/.exec(
      url,
    ) ?? [];
  if (file) return file + (from ? ":" + from : "") + (to ? "-" + to : "");
  return url.replace(/^https:\/\/[^/]*\/?|[?#].*$|\/$/g, "") || hostOf(url);
}
const hostOf = (url: string) => url.split("/")[2]!;

/** The sources of an answer under it, folded, with the numbers they have in the text. */
function Sources({ urls, copy }: { urls: string[]; copy: Strings }) {
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>
        <TraceLine>
          <TraceIcon>
            <GlobeIcon />
          </TraceIcon>
          <TraceTitle>{copy.sources(urls.length)}</TraceTitle>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <Trace>
          {urls.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              <TraceLine>
                <TraceTitle>
                  {i + 1}. {placeOf(url)} · {hostOf(url)}
                  <span className="sr-only"> ({copy.newTab})</span>
                </TraceTitle>
                <TraceIcon>
                  <ArrowUpRightIcon />
                </TraceIcon>
              </TraceLine>
            </a>
          ))}
        </Trace>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** An answer, its "[1](address)" links drawn as numbered sources. */
function Answer({
  text,
  copy,
  streaming = false,
}: {
  text: string;
  copy: Strings;
  streaming?: boolean;
}) {
  const urls: string[] = [];
  const cited = text.replace(/\[\d+\]\((https:[^)\s]+)\)/g, (_, url: string) => {
    if (!urls.includes(url)) urls.push(url);
    return `[${urls.indexOf(url) + 1}]`;
  });
  return (
    <>
      <Markdown streaming={streaming} citations={urls.map((url) => ({ url, title: placeOf(url) }))}>
        {cited}
      </Markdown>
      {!streaming && urls.length > 1 && <Sources urls={urls} copy={copy} />}
    </>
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

/** Whether a person can see the page: behind another app's window it runs on, unpainted. */
const onScreen = () =>
  !document.hidden && (frameElement?.checkVisibility({ visibilityProperty: true }) ?? true);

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
  const { id, unread } = ticket;
  const { seen } = store;
  useEffect(() => {
    if (!unread) return;
    const look = () => onScreen() && seen(id);
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [unread, id, seen]);

  return (
    <div className="flex h-dvh flex-col">
      <AppTitleRow
        title={ticket.title || copy.newTicket}
        status={
          ticket.status === "failed" && ticket.stopped ? copy.stoppedStatus : copy[ticket.status]
        }
        back={{ id: "back", label: copy.allTickets, onPress: () => go("/") }}
        buttons={
          resolved
            ? []
            : [
                {
                  id: "resolve",
                  label: copy.resolve,
                  disabled: running || store.busy,
                  onPress: () => void send({ action: "resolve" }),
                },
              ]
        }
      />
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
                    {role === "user" ? text : <Answer text={text} copy={copy} />}
                  </Turn>
                </MessageScrollerItem>
              ))}
              {running && live.draft && (
                <MessageScrollerItem messageId="draft">
                  <Turn>
                    <Answer text={live.draft} copy={copy} streaming />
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
                  <Marker>
                    <MarkerContent>{copy.leave}</MarkerContent>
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
