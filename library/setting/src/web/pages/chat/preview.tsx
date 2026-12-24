/**
 * The page's live preview: a conversation at work, drawn by the transcript's own parts from made-up
 * items, so it follows the choices the way every conversation does and needs nothing of its own for
 * it. The run is still going on: a finished one is folded in two of the three displays, and there
 * the choice would not show.
 *
 * Like the preview in Appearance it is one picture, of one height whatever is chosen; the
 * transcript stands at its end, and what does not fit is above the edge.
 */
import { memo, type CSSProperties } from "react";
import {
  FloatingBall,
  FloatingBallTrigger,
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  cn,
} from "@prismshadow/penguin-kit";
import { S, type ChatItem, type SendShortcut } from "@prismshadow/penguin-web/internal";
import { MessageItems, type StreamRenderContext } from "@prismshadow/penguin-web/internal-hub";
import { LayoutGridIcon, PlusIcon } from "lucide-react";
import { PreviewWindow } from "../../appearance-preview";
import { SendKeys } from "./pictures";
import { T } from "./strings";

/** The conversation at rest between two steps: it goes on, and no clock runs. */
const AT_WORK: StreamRenderContext = {
  origin: [],
  pendingApprovals: new Map(),
  onApprove: async () => {},
  taskRunning: true,
};

const step = (
  id: number,
  name: string,
  args: Record<string, string>,
  output: string,
  durationMs: number,
): ChatItem => ({
  kind: "tool_call",
  id,
  toolCallId: `preview-${id}`,
  name,
  argumentsText: JSON.stringify(args),
  callStreaming: false,
  callComplete: true,
  output,
  outputStreaming: false,
  outputComplete: true,
  durationMs,
});

function exchange(): ChatItem[] {
  const words = T.preview;
  return [
    { kind: "user_text", id: 1, text: words.before.message },
    { kind: "assistant_text", id: 2, text: words.before.reply, streaming: false },
    { kind: "user_text", id: 3, text: words.message },
    { kind: "assistant_text", id: 4, text: words.reply, streaming: false },
    { kind: "thinking", id: 5, thinking: words.thinking, streaming: false, durationMs: 3000 },
    step(6, "exec_command", { cmd: "brew info penguin" }, words.info, 4600),
  ];
}

const Transcript = memo(function Transcript() {
  return <MessageItems items={exchange()} ctx={AT_WORK} />;
});

const RoundButton = memo(function RoundButton({ tucked }: { tucked: boolean }) {
  return (
    <FloatingBall defaultValue={{ side: "right", y: 0.42, tucked }}>
      <FloatingBallTrigger aria-label={S.dock.launcher}>
        <LayoutGridIcon />
      </FloatingBallTrigger>
    </FloatingBall>
  );
});

const Composer = memo(function Composer({ sendKey }: { sendKey: SendShortcut }) {
  return (
    <PromptInput variant="raised" inline>
      <PromptInputBody>
        <PromptInputTextarea defaultValue={T.preview.draft} className="text-base" />
      </PromptInputBody>
      <PromptInputFooter>
        <PromptInputTools>
          <PromptInputButton size="icon-sm" aria-label={S.chat.plusMenu}>
            <PlusIcon />
          </PromptInputButton>
        </PromptInputTools>
        <span className="ms-auto flex items-center gap-2">
          <SendKeys value={sendKey} />
          <PromptInputSubmit disabled={false} aria-label={S.chat.send} />
        </span>
      </PromptInputFooter>
    </PromptInput>
  );
});

/** What the window shows. It is not drawn anew with the window's name, which every choice changes. */
const Conversation = memo(function Conversation({
  wallpaper,
  sendKey,
  ball,
}: {
  wallpaper: boolean;
  sendKey: SendShortcut;
  ball: boolean;
}) {
  return (
    <div
      className={cn(
        "relative flex min-w-0 flex-1 flex-col gap-3 px-4 pb-3 @[34rem]:px-[5.5rem]",
        !wallpaper && "bg-background",
      )}
    >
      {/* Turned over, it stands at its end and stays there while a step opens; what goes over
          its top edge fades out, as in a chat. */}
      <div
        className="flex min-h-0 flex-1 flex-col-reverse overflow-hidden scroll-fade-y"
        // Nothing scrolls here, so the edge is said once instead of measured (useScrollFade).
        style={{ "--scroll-fade-t": "calc(var(--spacing) * 8)" } as CSSProperties}
      >
        {/* On a narrow page the text ends before the round button's handle. */}
        <div className="shrink-0 pt-4 @max-[34rem]:pe-6">
          <Transcript />
        </div>
      </div>
      <Composer sendKey={sendKey} />
      <div
        className={cn(
          "transition-opacity duration-(--duration-state) ease-(--ease-out)",
          !ball && "opacity-0",
        )}
      >
        {/* As in a chat: beside the text where there is room, else in its handle at the edge. */}
        <span className="hidden @[34rem]:contents">
          <RoundButton tucked={false} />
        </span>
        <span className="contents @[34rem]:hidden">
          <RoundButton tucked />
        </span>
      </div>
    </div>
  );
});

export function ChatPreview({
  label,
  sendKey,
  ball,
}: {
  label: string;
  sendKey: SendShortcut;
  /** Whether the round button at the conversation's edge is shown. */
  ball: boolean;
}) {
  return (
    <PreviewWindow label={label} slot="chat-preview" className="h-[25rem]">
      {(wallpaper) => <Conversation wallpaper={wallpaper} sendKey={sendKey} ball={ball} />}
    </PreviewWindow>
  );
}
