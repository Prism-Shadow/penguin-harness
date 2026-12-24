import { MessageCirclePlusIcon, XIcon } from "lucide-react";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Bubble,
  BubbleContent,
  Button,
  ChatHeader,
  ChatHeaderActions,
  ChatHeaderContent,
  ChatHeaderTitle,
  CodeBlock,
  CodeBlockContent,
  Confirmation,
  ConfirmationAction,
  ConfirmationActions,
  ConfirmationRequest,
  ConfirmationTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  Markdown,
  Marker,
  MarkerContent,
  MarkerIcon,
  Message,
  MessageContent,
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
  Spinner,
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
  type ToolState,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Trace,
} from "@prismshadow/penguin-kit";
import type { Approval } from "./api.js";
import { type Exchange, exchanges, type ToolPart } from "./conversation.js";
import { page } from "./deck.js";
import { MessageBox } from "./message-box.js";
import { S } from "./strings.js";
import { ask, decide, isRunning, newTalk, setDraft, stop, talk } from "./talk.js";

const toolState = ({ status }: ToolPart): ToolState =>
  status === "running"
    ? "input-available"
    : status === "failed"
      ? "output-error"
      : status === "denied"
        ? "output-denied"
        : "output-available";

function parsed(input: unknown): unknown {
  if (typeof input !== "string") return input;
  try {
    return JSON.parse(input) as unknown;
  } catch {
    return input;
  }
}

function Call({ part }: { part: ToolPart }) {
  const input = parsed(part.input);
  const failed = part.status === "failed";
  return (
    <Tool state={toolState(part)}>
      <ToolHeader title={S.tools[part.name] ?? (part.name || S.toolCall)} input={input} />
      <ToolContent>
        {part.input && <ToolInput input={input} />}
        {part.output && (
          <ToolOutput {...(failed ? { errorText: part.output } : { output: part.output })} />
        )}
      </ToolContent>
    </Tool>
  );
}

/** What the Agent asks to do, in full, before it may. */
function Question({ approval }: { approval: Approval }) {
  const deciding = talk.use((s) => s.deciding.includes(approval.tool_call.tool_call_id));
  const { name, arguments: input } = approval.tool_call;
  const args = parsed(input) as { command?: unknown; cmd?: unknown } | null;
  const command = args?.command ?? args?.cmd;
  return (
    <Confirmation state="approval-requested" approval={{ approved: undefined }}>
      <ConfirmationTitle>{S.approvalTitle(S.tools[name] ?? name)}</ConfirmationTitle>
      <ConfirmationRequest>
        <CodeBlock size="sm">
          <CodeBlockContent wrap>
            {typeof command === "string" ? command : JSON.stringify(args, null, 2)}
          </CodeBlockContent>
        </CodeBlock>
      </ConfirmationRequest>
      <ConfirmationActions>
        <ConfirmationAction
          decision="deny"
          disabled={deciding}
          onClick={() => decide(approval, "deny")}
        >
          {S.deny}
        </ConfirmationAction>
        <ConfirmationAction
          decision="allow"
          disabled={deciding}
          onClick={() => decide(approval, "allow")}
        >
          {S.allow}
        </ConfirmationAction>
      </ConfirmationActions>
    </Confirmation>
  );
}

function Answer({
  exchange,
  approvals,
  busy,
}: {
  exchange: Exchange;
  approvals: Approval[];
  busy: boolean;
}) {
  const { prompt, status, parts, error } = exchange;
  const active = status === "running";
  const last = parts.at(-1);
  // A step that runs says so itself; between two steps nothing on screen would.
  const between =
    active &&
    approvals.length === 0 &&
    !(last?.kind === "tool" ? last.status === "running" : last?.partial);
  return (
    <Message>
      <MessageContent className="gap-3">
        {parts.map((part, index) =>
          part.kind === "tool" ? (
            <Trace key={index}>
              <Call part={part} />
            </Trace>
          ) : part.kind === "thinking" ? (
            <Reasoning key={index} isStreaming={active && part.partial}>
              <ReasoningTrigger />
              <ReasoningContent>{part.text}</ReasoningContent>
            </Reasoning>
          ) : (
            <Markdown key={index} size="sm">
              {part.text}
            </Markdown>
          ),
        )}
        {approvals.map((approval) => (
          <Question key={approval.id} approval={approval} />
        ))}
        {(between || status === "queued") && (
          <Marker role="status">
            <MarkerIcon>
              <Spinner />
            </MarkerIcon>
            <MarkerContent>{status === "queued" ? S.queued : S.working}</MarkerContent>
          </Marker>
        )}
        {(status === "failed" || status === "stopped") && (
          <Alert variant={status === "failed" ? "destructive" : "default"}>
            <AlertDescription>
              {status === "failed" ? error || S.aiFailed : S.stopped}
            </AlertDescription>
            <AlertAction>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void ask(prompt)}>
                {S.retry}
              </Button>
            </AlertAction>
          </Alert>
        )}
      </MessageContent>
    </Message>
  );
}

function Talk() {
  const { talk: now, trace, approvals } = talk.use((s) => s);
  const busy = isRunning(now);
  const all = exchanges(now.messages, trace, busy);
  if (all.length === 0)
    return (
      <Empty className="min-h-0 flex-1">
        <EmptyHeader>
          <EmptyDescription>{S.hintEmpty}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <MessageScrollerProvider>
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport>
          <MessageScrollerContent id="talk" className="gap-5 p-4">
            {all.map((exchange) => (
              <MessageScrollerItem key={exchange.key} scrollAnchor>
                <div className="flex flex-col gap-3">
                  {exchange.prompt && (
                    <Message align="end">
                      <MessageContent>
                        <Bubble align="end" variant="muted">
                          <BubbleContent>{exchange.prompt}</BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  )}
                  <Answer
                    exchange={exchange}
                    approvals={exchange.current ? approvals : []}
                    busy={busy}
                  />
                </div>
              </MessageScrollerItem>
            ))}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  );
}

function Composer() {
  const text = talk.use((s) => s.draft);
  const busy = talk.use((s) => isRunning(s.talk));
  const slide = page.use((s) => s.slide);
  const selected = page.use((s) => s.selection.length);
  return (
    <MessageBox
      text={text}
      onText={setDraft}
      hints={[S.promptPlaceholder, S.promptShort]}
      busy={busy}
      onSend={(about) => {
        setDraft("");
        void ask(about);
      }}
      onStop={() => void stop()}
      details={
        slide.total > 0 && (
          <span id="context">
            {S.contextSlide(Math.min(slide.index + 1, slide.total), slide.total)}
            {selected > 0 && ` · ${S.contextSelection(selected)}`}
          </span>
        )
      }
    />
  );
}

function HeaderButton({
  label,
  onClick,
  children,
  disabled,
  className,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            className={className}
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The conversation about the open deck: beside the slides, in their place without room for both. */
export function ChatPanel({ onClose }: { onClose: () => void }) {
  const empty = talk.use((s) => s.talk.messages.length === 0);
  return (
    <aside
      aria-label={S.askAi}
      className="absolute inset-0 z-10 flex min-w-0 flex-col bg-background lg:static lg:w-88 lg:shrink-0 lg:border-s"
    >
      <ChatHeader>
        <ChatHeaderContent>
          <ChatHeaderTitle>{S.askAi}</ChatHeaderTitle>
        </ChatHeaderContent>
        <ChatHeaderActions>
          <HeaderButton label={S.newChat} disabled={empty} onClick={() => void newTalk()}>
            <MessageCirclePlusIcon />
          </HeaderButton>
          <HeaderButton label={S.close} onClick={onClose}>
            <XIcon />
          </HeaderButton>
        </ChatHeaderActions>
      </ChatHeader>
      <Talk />
      <div className="shrink-0 px-3 pt-1 pb-3">
        <Composer />
      </div>
    </aside>
  );
}
