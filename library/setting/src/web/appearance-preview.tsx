/**
 * The Appearance page's live preview: a small window of the app with one exchange in it, drawn by
 * the parts a conversation is drawn by (the sidebar's rows, the message bubble, the reply's
 * Markdown with its code block, the message box) and wearing what the page wears, wallpaper
 * included. So it shows a choice the moment the page takes it, and needs nothing of its own for it.
 *
 * It is the first thing on the page and scrolls away with it, like any other part of it. It is one
 * picture: a screen reader hears what it shows in one line, and nothing in it can be pressed or
 * reached by the keyboard.
 *
 * It is as high at every text size and in every theme: larger text shows less of the conversation,
 * as it does in the window itself, and nothing under it moves for a choice. While the text size is
 * being dragged the picture alone is drawn at the new size (`zoom`). What it holds goes by the
 * room it has at that size, so letting go, when the page takes the size over, changes nothing in it.
 */
import { memo, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  Bubble,
  BubbleContent,
  CodeBlock,
  CodeBlockContent,
  CodeBlockLine,
  Markdown,
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  SidebarMenuButton,
  cn,
} from "@prismshadow/penguin-kit";
import { S, backgroundStyle, useBackground } from "@prismshadow/penguin-web/internal";
import { CircleCheckIcon, PlusIcon, SquarePenIcon } from "lucide-react";

/** How far down the window's picture the preview looks, by the picture's own alignment. */
const PART: Readonly<Record<string, string>> = { top: "0%", center: "50%", bottom: "100%" };

/**
 * The kit's tokens take the theme's values on the root (its theme-pack.css), so values of the
 * picture's own have to be taken again here: those that the exchange is drawn with.
 */
const KIT_TOKENS: Readonly<Record<string, string>> = {
  "--chrome": "var(--ui-shell-field)",
  "--background": "var(--ui-shell-main-bg)",
  "--foreground": "var(--ui-fg)",
  "--surface": "var(--ui-inset)",
  "--card": "var(--ui-surface)",
  "--primary": "var(--ui-accent)",
  "--primary-foreground": "var(--ui-accent-fg)",
  "--secondary": "var(--ui-surface-muted)",
  "--secondary-foreground": "var(--ui-fg)",
  "--muted": "var(--ui-surface-muted)",
  "--muted-foreground": "var(--ui-fg-muted)",
  "--accent": "var(--ui-accent-muted)",
  "--highlight": "var(--accent)",
  "--border": "var(--ui-line)",
  "--input": "var(--ui-line-emphasis)",
  "--sidebar": "var(--chrome)",
  "--sidebar-foreground": "var(--ui-fg)",
  "--sidebar-muted-foreground": "var(--ui-fg-muted)",
  "--sidebar-accent-foreground": "var(--ui-fg)",
  "--code-string": "var(--ui-tone-info-fg)",
  "--code-comment": "var(--muted-foreground)",
  "--radius": "var(--ui-radius-md)",
  "--radius-xs": "calc(var(--ui-radius-md) * 0.4)",
  "--radius-sm": "calc(var(--ui-radius-md) * 0.6)",
  "--radius-md": "calc(var(--ui-radius-md) * 0.8)",
  "--radius-lg": "var(--ui-radius-md)",
  "--radius-xl": "calc(var(--ui-radius-md) * 1.4)",
  "--radius-2xl": "calc(var(--ui-radius-md) * 1.8)",
};

export function AppearancePreview({
  label,
  stage,
  card,
  values,
}: {
  label: string;
  /** A theme's `--ui-*` values that the picture alone wears. */
  values?: Readonly<Record<string, string>> | undefined;
  /** What the window is drawn on. While the text size is dragged, the page sets its `zoom`. */
  stage: RefObject<HTMLDivElement | null>;
  /** What wears `values`: the page sets one of them on it while its slider is held. */
  card?: RefObject<HTMLDivElement | null>;
}) {
  return (
    <PreviewWindow
      label={label}
      stage={stage}
      card={card}
      values={values}
      slot="appearance-preview"
      // ui-allow hand-size, hand-width: in pixels, so the text size chosen under it moves nothing
      className="h-[232px] @[560px]:h-[288px]"
    >
      {(wallpaper) => <Exchange wallpaper={wallpaper} />}
    </PreviewWindow>
  );
}

/** The picture of a window that a Settings page shows what it sets in: the shell and its wallpaper. */
export function PreviewWindow({
  label,
  stage,
  card,
  values,
  slot,
  className,
  children,
}: {
  label: string;
  values?: Readonly<Record<string, string>> | undefined;
  stage?: RefObject<HTMLDivElement | null>;
  card?: RefObject<HTMLDivElement | null> | undefined;
  slot: string;
  /** Its height, the same whatever is chosen, so nothing under it moves. */
  className: string;
  children: (wallpaper: boolean) => ReactNode;
}) {
  const { image, settings } = useBackground();
  const share = PART[settings.position.split(" ")[1] ?? "center"] ?? "50%";
  return (
    <div
      role="img"
      aria-label={label}
      data-slot={slot}
      // Its text changes size while a slider is held: the browser must not hold the page to it, or
      // the slider would move away under the hand.
      className="@container [overflow-anchor:none]"
    >
      {/* ui-allow hand-box: a drawn window, in the theme's own colours */}
      <div
        ref={card}
        inert
        {...(values !== undefined ? { style: { ...values, ...KIT_TOKENS } as CSSProperties } : {})}
        className={cn(
          "text-foreground relative isolate overflow-hidden rounded-xl bg-chrome ring-1 ring-foreground/10 [contain:layout_paint]",
          className,
        )}
      >
        {image !== null && (
          <div className="absolute inset-0 bg-background [container-type:size]">
            {/* The window's own picture, made smaller as a whole, so it is as large beside the
                preview as beside the app in every mode. The preview is lower than the window: of
                the picture's height it shows the part the picture is aligned to. */}
            <div
              className="absolute h-[max(100vh,calc(100cqh/var(--shrink)))] w-screen origin-top-left scale-(--shrink) [--shrink:tan(atan2(100cqw,100vw))]"
              style={{
                ...backgroundStyle(image, settings),
                top: share,
                translate: `0 calc(-1 * ${share} * var(--shrink))`,
              }}
            />
          </div>
        )}
        <div ref={stage} className="relative flex h-full [container-type:size]">
          {children(image !== null)}
        </div>
      </div>
    </div>
  );
}

/** The window's insides, which no choice draws again: they read everything from the page's tokens. */
const Exchange = memo(function Exchange({ wallpaper }: { wallpaper: boolean }) {
  const words = S.settings.preview;
  return (
    <>
      <div
        className={cn(
          "hidden w-42 shrink-0 flex-col gap-px p-2 @lg:flex",
          wallpaper && "bg-chrome/88",
        )}
      >
        <SidebarMenuButton size="compact" render={<div />}>
          <SquarePenIcon />
          <span className="truncate">{S.nav.newChat}</span>
        </SidebarMenuButton>
        {words.chats.map((title, index) => (
          <SidebarMenuButton key={title} size="compact" isActive={index === 0} render={<div />}>
            <span className={cn("truncate", index !== 0 && "text-sidebar-foreground/80")}>
              {title}
            </span>
          </SidebarMenuButton>
        ))}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col gap-2 px-3 pb-2.5 @max-3xs:px-1.5 @max-3xs:pb-1.5 @lg:border-s @lg:border-foreground/10",
          // Over a wallpaper the page is the picture itself, up to the sidebar's edge.
          !wallpaper && "bg-background",
        )}
      >
        {/* Up from the message box, as in a conversation. In larger text the line about the run
            goes first, then the comment, then the words of the reply: the message, code and the
            box stay. What still does not fit is left out whole. */}
        <div className="flex min-h-0 flex-1 flex-col-reverse flex-wrap gap-1.5 overflow-hidden">
          <CodeBlock className="w-full shrink-0">
            <CodeBlockContent>
              <CodeBlockLine className="hidden text-(--code-comment) [@container(min-height:16.5rem)]:block">
                {`# ${words.comment}`}
              </CodeBlockLine>
              <CodeBlockLine>
                brew <span className="text-(--code-string)">install penguin</span>
              </CodeBlockLine>
            </CodeBlockContent>
          </CodeBlock>
          <Markdown className="hidden w-full shrink-0 [@container(min-height:14rem)]:block">
            {words.reply}
          </Markdown>
          <p className="hidden w-full shrink-0 items-center gap-1.5 text-sm text-muted-foreground @2xl:flex">
            <CircleCheckIcon className="size-4" />
            {[S.chat.workDone, S.chat.workGroupSteps(2), "8s"].join(" · ")}
          </p>
          <div className="flex w-full shrink-0 justify-end">
            <Bubble variant="muted" align="end">
              <BubbleContent>{words.message}</BubbleContent>
            </Bubble>
          </div>
        </div>
        <PromptInput variant="raised" inline>
          <PromptInputBody>
            <PromptInputTextarea
              placeholder={S.chat.inputPlaceholderShort}
              className="text-base @max-3xs:text-sm"
            />
          </PromptInputBody>
          <PromptInputFooter>
            <PromptInputTools>
              <PromptInputButton size="icon-sm" aria-label={S.chat.plusMenu}>
                <PlusIcon />
              </PromptInputButton>
            </PromptInputTools>
            <PromptInputSubmit disabled={false} aria-label={S.chat.send} />
          </PromptInputFooter>
        </PromptInput>
      </div>
    </>
  );
});
