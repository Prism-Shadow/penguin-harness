import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon } from "lucide-react";
import {
  AlertAction,
  AlertBanner,
  AlertTitle,
  Button,
  ChatHeader,
  ChatHeaderTitle,
  Spinner,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { ChatPanel } from "./chat-panel.js";
import { focusEditor, keepCopy, page, setEditorFrame, setSide } from "./deck.js";
import { S } from "./strings.js";

/**
 * The deck in show, on the whole screen, or on the whole page where the browser gives no more. The
 * arrow keys turn its pages and Escape goes back to the editor; the bar with the way back shows
 * only while the pointer is at the top.
 */
function Player({ html, token, onClose }: { html: string; token: string; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const title = page.use((s) => s.title);
  const [bar, setBar] = useState(false);
  useEffect(() => {
    // Escape on the whole screen is the browser's: it says so by leaving it.
    const left = () => document.fullscreenElement === null && onClose();
    document.addEventListener("fullscreenchange", left);
    stage.current?.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
    return () => document.removeEventListener("fullscreenchange", left);
  }, [onClose]);
  useEffect(() => {
    // The keys go where the focus is, and the press that began this was in another document.
    // A frame that already counts as focused here takes no focus again, so it is let go first.
    const take = () => {
      frame.current?.blur();
      window.focus();
      frame.current?.focus();
    };
    take();
    const hear = ({ source, data }: MessageEvent) => {
      if (source !== frame.current?.contentWindow || data?.token !== token) return;
      if (data.type === "playing") take();
      if (data.type === "close") onClose();
      if (data.type === "top") setBar(data.top === true);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("message", hear);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("message", hear);
      window.removeEventListener("keydown", key);
      // The keyboard goes back to the slides, not away with the player.
      window.focus();
      focusEditor();
    };
  }, [token, onClose]);
  return (
    <div ref={stage} className="fixed inset-0 bg-background">
      <iframe
        ref={frame}
        id="player-frame"
        title={S.present}
        sandbox="allow-scripts"
        srcDoc={html}
        className="size-full"
      />
      {bar && (
        <div className="absolute inset-x-0 top-0 bg-background">
          <ChatHeader>
            <Button variant="ghost" size="sm" data-press="end-show" onClick={onClose}>
              <ArrowLeftIcon />
              {S.backToEdit}
            </Button>
            <ChatHeaderTitle>{title}</ChatHeaderTitle>
          </ChatHeader>
        </div>
      )}
    </div>
  );
}

export function DeckPage({ show, onEndShow }: { show: string | null; onEndShow: () => void }) {
  const open = page.use((s) => s.open);
  const ready = page.use((s) => s.ready);
  const gone = page.use((s) => s.gone);
  const chat = page.use((s) => s.side === "chat");
  if (!open) return null;
  return (
    <>
      {gone && (
        <AlertBanner variant="warning">
          <AlertTitle>{S.gone}</AlertTitle>
          <AlertAction>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void keepCopy().catch(() => toast.error(S.createFailed))}
            >
              {S.keepCopy}
            </Button>
          </AlertAction>
        </AlertBanner>
      )}
      <div className="relative flex min-h-0 flex-1">
        {/* Without room for both the chat stands in the slides' place. */}
        <div
          role="region"
          aria-label={S.frameTitle}
          className={cn("relative min-w-0 flex-1", chat && "max-lg:invisible")}
        >
          <iframe
            key={open.token}
            ref={setEditorFrame}
            id="editor"
            title={S.frameTitle}
            sandbox="allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox"
            inert={!ready}
            srcDoc={open.html}
            className="absolute inset-0 size-full"
          />
          {!ready && (
            <div className="absolute inset-0 flex items-center justify-center bg-background">
              <Spinner />
            </div>
          )}
        </div>
        {chat && <ChatPanel onClose={() => setSide(null)} />}
        {show !== null && <Player html={show} token={open.token} onClose={onEndShow} />}
      </div>
    </>
  );
}
