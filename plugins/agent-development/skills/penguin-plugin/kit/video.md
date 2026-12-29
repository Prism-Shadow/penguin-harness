# Video

A video player with keyboard control, and an embed for YouTube, Vimeo and Bilibili.

Import from `@prismshadow/penguin-kit`: `Video`, `VideoMedia`, `VideoControls`, `VideoPlayButton`, `VideoMuteButton`, `VideoFullscreenButton`, `VideoTime`, `VideoSeek`, `VideoSpeed`, `VideoEmbed`.

## Props

- **VideoPlayButton** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **VideoMuteButton** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **VideoFullscreenButton** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`
- **VideoSeek** `defaultValue?: number | readonly number[]`, `form?: string`, `disabled?: boolean`, `name?: string`, `orientation?: "horizontal" | "vertical"`, `min?: number`, `format?: NumberFormatOptions`, `step?: number`, `locale?: Locale | readonly (string | Locale)[] | string`, `minStepsBetweenValues?: number`, `largeStep?: number`, `thumbAlignment?: "center" | "edge" | "edge-client-only"`, `thumbCollisionBehavior?: "none" | "push" | "swap"`, `onValueCommitted?: (value: number | readonly number[]) => void`, `getAriaValueText?: (formattedValue: string, value: number, index: number) => string`, `getAriaLabel?: (index: number) => string`, `scrollsPage?: boolean`
- **VideoSpeed** `focusableWhenDisabled?: boolean`, `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `rates?: number[]`

## Usage

```tsx
import { Video, VideoControls, VideoMedia } from "@prismshadow/penguin-kit"
```

```tsx
<Video>
  <VideoMedia src="/replays/sess_01HZX8M4Q2K9WZ7RTV3B6N.mp4" preload="metadata" />
  <VideoControls />
</Video>
```

## Composition

```text
Video
├── VideoMedia
└── VideoControls
    ├── VideoPlayButton
    ├── VideoTime
    ├── VideoSeek
    ├── VideoMuteButton
    ├── VideoSpeed
    └── VideoFullscreenButton
VideoEmbed
```

`VideoControls` without children holds every control in that order.

## A whole example

```tsx
import {
  Video,
  VideoControls,
  VideoFullscreenButton,
  VideoMedia,
  VideoMuteButton,
  VideoPlayButton,
  VideoSeek,
  VideoSpeed,
  VideoTime,
} from "@prismshadow/penguin-kit"

export function VideoDemo() {
  return (
    <Video className="@container w-full max-w-xl">
      <VideoMedia
        src="/videos/sample.mp4"
        poster="/videos/sample-poster.jpg"
        preload="metadata"
        aria-label="Session replay"
      />
      {/* In a narrow box the seek bar takes a line of its own, above the buttons. */}
      <VideoControls className="@max-sm:flex-wrap">
        <VideoPlayButton />
        <VideoTime />
        <VideoSeek className="@max-sm:order-first @max-sm:basis-full" />
        <VideoMuteButton className="@max-sm:ms-auto" />
        <VideoSpeed />
        <VideoFullscreenButton />
      </VideoControls>
    </Video>
  )
}
```
