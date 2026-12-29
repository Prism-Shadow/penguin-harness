# Video

A video player with keyboard control, and an embed for YouTube, Vimeo and Bilibili.

Import from `@prismshadow/penguin-kit`: `Video`, `VideoMedia`, `VideoControls`, `VideoPlayButton`, `VideoMuteButton`, `VideoFullscreenButton`, `VideoTime`, `VideoSeek`, `VideoSpeed`, `VideoEmbed`.

## Props

- **VideoPlayButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `focusableWhenDisabled?: boolean`
- **VideoMuteButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `focusableWhenDisabled?: boolean`
- **VideoFullscreenButton** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `focusableWhenDisabled?: boolean`
- **VideoSeek** `getAriaLabel?: (index: number) => string`, `getAriaValueText?: (formattedValue: string, value: number, index: number) => string`, `scrollsPage?: boolean`, `defaultValue?: number | readonly number[]`, `disabled?: boolean`, `format?: NumberFormatOptions`, `locale?: Locale | readonly (string | Locale)[] | string`, `min?: number`, `minStepsBetweenValues?: number`, `name?: string`, `form?: string`, `orientation?: "horizontal" | "vertical"`, `step?: number`, `largeStep?: number`, `thumbAlignment?: "center" | "edge" | "edge-client-only"`, `thumbCollisionBehavior?: "none" | "push" | "swap"`, `onValueCommitted?: (value: number | readonly number[]) => void`
- **VideoSpeed** `variant?: "default" | "destructive" | "field" | "ghost" | "link" | "outline" | "secondary"`, `size?: "default" | "icon" | "icon-lg" | "icon-sm" | "icon-xs" | "lg" | "sm" | "xs"`, `shape?: "cell" | "default" | "pill"`, `align?: "center" | "start"`, `touch?: boolean`, `unchanged?: boolean`, `rates?: number[]`, `focusableWhenDisabled?: boolean`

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

`VideoControls` without children holds every control in that order. In a narrow video the time and the seek bar take a line above the buttons.

## A whole example

```tsx
import { Video, VideoControls, VideoMedia } from "@prismshadow/penguin-kit"

export function VideoDemo() {
  return (
    <Video className="w-full max-w-xl">
      <VideoMedia
        src="/videos/sample.mp4"
        poster="/videos/sample-poster.jpg"
        preload="metadata"
        aria-label="Session replay"
      />
      <VideoControls />
    </Video>
  )
}
```
