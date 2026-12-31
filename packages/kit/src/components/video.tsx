"use client"

import * as React from "react"
import {
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  TriangleAlertIcon,
  Volume2Icon,
  VolumeXIcon,
} from "lucide-react"
import { cn } from "../lib/utils"
import { useKitStrings } from "./kit-provider"

import { Button } from "./button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "./dropdown-menu"
import { Slider } from "./slider"

interface VideoState {
  paused: boolean
  muted: boolean
  time: number
  duration: number
  rate: number
  fullscreen: boolean
  status: "loading" | "ready" | "error"
}

interface VideoContextValue extends VideoState {
  video: React.RefObject<HTMLVideoElement | null>
  root: React.RefObject<HTMLDivElement | null>
  setState: React.Dispatch<React.SetStateAction<VideoState>>
  toggle: () => void
  seek: (time: number) => void
  toggleMute: () => void
  setRate: (rate: number) => void
  toggleFullscreen: () => void
}

const VideoContext = React.createContext<VideoContextValue | null>(null)

function useVideo() {
  const context = React.useContext(VideoContext)
  if (!context) throw new Error("Video parts must be used inside <Video>.")
  return context
}

/** m:ss, or h:mm:ss past an hour. */
function clock(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0
  const s = Math.floor(seconds % 60)
  const m = Math.floor(seconds / 60) % 60
  const h = Math.floor(seconds / 3600)
  const pad = (n: number) => String(n).padStart(2, "0")
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/**
 * A video player built from parts: the media and a control bar of play, seek, time, mute, speed
 * and full screen. Keys while it has focus: Space or K plays and pauses, ← and → seek 5 seconds,
 * M mutes, F goes full screen.
 */
function Video({ className, onKeyDown, ...props }: React.ComponentProps<"div">) {
  const video = React.useRef<HTMLVideoElement>(null)
  const root = React.useRef<HTMLDivElement>(null)
  const [state, setState] = React.useState<VideoState>({
    paused: true,
    muted: false,
    time: 0,
    duration: 0,
    rate: 1,
    fullscreen: false,
    status: "loading",
  })

  React.useEffect(() => {
    const onChange = () => setState((s) => ({ ...s, fullscreen: document.fullscreenElement === root.current }))
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  const value = React.useMemo<VideoContextValue>(
    () => ({
      ...state,
      video,
      root,
      setState,
      toggle: () => {
        const v = video.current
        if (!v) return
        if (v.paused) v.play().catch(() => {})
        else v.pause()
      },
      seek: (time) => {
        const v = video.current
        if (v) v.currentTime = Math.max(0, Math.min(time, v.duration || time))
      },
      toggleMute: () => {
        const v = video.current
        if (v) v.muted = !v.muted
      },
      setRate: (rate) => {
        const v = video.current
        if (v) v.playbackRate = rate
      },
      toggleFullscreen: () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        else root.current?.requestFullscreen?.().catch(() => {})
      },
    }),
    [state]
  )

  return (
    <VideoContext.Provider value={value}>
      <div
        ref={root}
        data-slot="video"
        data-paused={state.paused || undefined}
        data-status={state.status}
        className={cn("pk-video group/video relative isolate flex w-full flex-col overflow-hidden", className)}
        onKeyDown={(event) => {
          onKeyDown?.(event)
          if (event.defaultPrevented) return
          const target = event.target as HTMLElement
          if (target.closest("input, [role=slider], [role=menu], [role=menuitemradio]")) return
          const key = event.key.toLowerCase()
          if (key === " " || key === "k") {
            if (target.closest("button")) return
            event.preventDefault()
            value.toggle()
          } else if (key === "arrowleft" || key === "arrowright") {
            event.preventDefault()
            value.seek(state.time + (key === "arrowleft" ? -5 : 5))
          } else if (key === "m") value.toggleMute()
          else if (key === "f") value.toggleFullscreen()
        }}
        {...props}
      />
    </VideoContext.Provider>
  )
}

/** The `video` element. Clicking it plays and pauses. */
function VideoMedia({ className, onClick, ...props }: React.ComponentProps<"video">) {
  const t = useKitStrings()
  const { video, setState, toggle, status } = useVideo()
  const sync = () => {
    const v = video.current
    if (!v) return
    setState((s) => ({
      ...s,
      paused: v.paused,
      muted: v.muted || v.volume === 0,
      time: v.currentTime,
      duration: Number.isFinite(v.duration) ? v.duration : 0,
      rate: v.playbackRate,
    }))
  }
  // Metadata can arrive before React listens (a cached file, a fast disk): read what is there.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const v = video.current
    if (!v) return
    if (v.error) setState((s) => ({ ...s, status: "error" }))
    else if (v.readyState >= 1) {
      setState((s) => ({ ...s, status: "ready" }))
      sync()
    }
  }, [])
  return (
    <>
      <video
        ref={video}
        data-slot="video-media"
        playsInline
        className={cn("pk-video-media block h-auto w-full", className)}
        onClick={(event) => {
          onClick?.(event)
          if (!event.defaultPrevented) toggle()
        }}
        onLoadedMetadata={() => {
          setState((s) => ({ ...s, status: "ready" }))
          sync()
        }}
        onTimeUpdate={sync}
        onPlay={sync}
        onPause={sync}
        onVolumeChange={sync}
        onRateChange={sync}
        onDurationChange={sync}
        onError={() => setState((s) => ({ ...s, status: "error" }))}
        {...props}
      />
      {status === "error" && (
        <div data-slot="video-error" role="alert" className="pk-video-error absolute inset-0 flex flex-col items-center justify-center text-center">
          <TriangleAlertIcon />
          {t.videoError}
        </div>
      )}
    </>
  )
}

/**
 * The control bar over the bottom of the video. Without children it holds every control, and in a
 * narrow video the time and the seek bar stand on a line above the buttons. It hides
 * while the media has failed to load, since there is nothing to play or seek.
 */
function VideoControls({ className, children, ...props }: React.ComponentProps<"div">) {
  const { status } = useVideo()
  if (status === "error") return null
  return (
    <div
      data-slot="video-controls"
      className={cn("pk-video-controls absolute inset-x-0 bottom-0 z-10 flex flex-wrap items-center", className)}
      {...props}
    >
      {children ?? (
        <>
          <VideoPlayButton />
          <div className="pk-video-track flex min-w-0 grow flex-wrap items-center gap-1">
            <VideoTime />
            <VideoSeek />
          </div>
          <VideoMuteButton className="ms-auto" />
          <VideoSpeed />
          <VideoFullscreenButton />
        </>
      )}
    </div>
  )
}

const swapIcon = "col-start-1 row-start-1 flex transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)"

/** Two marks in one cell that cross-fade: `a` shows while `on`, `b` otherwise. */
function SwapIcons({ on, a, b }: { on: boolean; a: React.ReactElement; b: React.ReactElement }) {
  return (
    <span aria-hidden className="grid place-items-center">
      <span className={cn(swapIcon, !on && "opacity-0")}>{a}</span>
      <span className={cn(swapIcon, on && "opacity-0")}>{b}</span>
    </span>
  )
}

function VideoPlayButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  const t = useKitStrings()
  const { paused, toggle } = useVideo()
  return (
    <Button
      data-slot="video-play-button"
      variant="ghost"
      size="icon-sm"
      aria-label={paused ? t.play : t.pause}
      className={cn("pk-video-button", className)}
      onClick={toggle}
      {...props}
    >
      <SwapIcons on={paused} a={<PlayIcon />} b={<PauseIcon />} />
    </Button>
  )
}

function VideoMuteButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  const t = useKitStrings()
  const { muted, toggleMute } = useVideo()
  return (
    <Button
      data-slot="video-mute-button"
      variant="ghost"
      size="icon-sm"
      aria-label={muted ? t.unmute : t.mute}
      className={cn("pk-video-button", className)}
      onClick={toggleMute}
      {...props}
    >
      <SwapIcons on={muted} a={<VolumeXIcon />} b={<Volume2Icon />} />
    </Button>
  )
}

function VideoFullscreenButton({ className, ...props }: React.ComponentProps<typeof Button>) {
  const t = useKitStrings()
  const { fullscreen, toggleFullscreen } = useVideo()
  return (
    <Button
      data-slot="video-fullscreen-button"
      variant="ghost"
      size="icon-sm"
      aria-label={fullscreen ? t.exitFullscreen : t.fullscreen}
      className={cn("pk-video-button", className)}
      onClick={toggleFullscreen}
      {...props}
    >
      <SwapIcons on={fullscreen} a={<MinimizeIcon />} b={<MaximizeIcon />} />
    </Button>
  )
}

/** Elapsed and total time: `1:05 / 3:20`. */
function VideoTime({ className, ...props }: React.ComponentProps<"span">) {
  const { time, duration } = useVideo()
  return (
    <span data-slot="video-time" className={cn("pk-video-time shrink-0 whitespace-nowrap tabular-nums", className)} {...props}>
      {clock(time)} / {clock(duration)}
    </span>
  )
}

/** The seek bar, a Slider over the video's duration. */
function VideoSeek({ className, ...props }: Omit<React.ComponentProps<typeof Slider>, "value" | "onValueChange" | "max">) {
  const t = useKitStrings()
  const { time, duration, seek } = useVideo()
  return (
    <Slider
      data-slot="video-seek"
      aria-label={t.seek}
      value={[time]}
      max={duration || 1}
      step={0.1}
      onValueChange={(next) => seek(Array.isArray(next) ? (next[0] ?? 0) : (next as number))}
      aria-valuetext={`${clock(time)} / ${clock(duration)}`}
      className={cn("pk-video-seek min-w-16 flex-1", className)}
      {...props}
    />
  )
}

/** Playback speed, as a menu of rates. */
function VideoSpeed({
  className,
  rates = [0.5, 1, 1.25, 1.5, 2],
  ...props
}: React.ComponentProps<typeof Button> & { rates?: number[] }) {
  const t = useKitStrings()
  const { rate, setRate } = useVideo()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            data-slot="video-speed"
            variant="ghost"
            size="sm"
            aria-label={t.playbackSpeedRate.replace("{rate}", String(rate))}
            className={cn("pk-video-button pk-video-speed tabular-nums", className)}
            {...props}
          />
        }
      >
        {rate}×
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top">
        <DropdownMenuRadioGroup value={String(rate)} onValueChange={(next) => setRate(Number(next))}>
          {rates.map((r) => (
            <DropdownMenuRadioItem key={r} value={String(r)}>
              {r}×
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Turns a YouTube, Vimeo or Bilibili page URL into its embed URL; other URLs pass through. */
function embedUrl(url: string) {
  try {
    const u = new URL(url)
    const host = u.hostname.replace(/^www\./, "")
    if (host === "youtu.be") return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}`
    if (host.endsWith("youtube.com")) {
      const id = u.searchParams.get("v") ?? u.pathname.match(/\/(?:embed|shorts)\/([^/?]+)/)?.[1]
      if (id) return `https://www.youtube-nocookie.com/embed/${id}`
    }
    if (host === "vimeo.com") return `https://player.vimeo.com/video/${u.pathname.split("/").filter(Boolean)[0]}`
    if (host === "bilibili.com") {
      const id = u.pathname.match(/\/video\/(BV\w+)/)?.[1]
      if (id) return `https://player.bilibili.com/player.html?bvid=${id}&autoplay=0`
    }
    return url
  } catch {
    return url
  }
}

/** A video hosted elsewhere (YouTube, Vimeo, Bilibili), from its page URL, in a 16:9 frame. */
function VideoEmbed({
  className,
  src,
  title,
  ...props
}: React.ComponentProps<"iframe"> & {
  /** The video's page URL or embed URL. */
  src: string
  /** The frame's accessible name: the video's title. */
  title: string
}) {
  return (
    <iframe
      data-slot="video-embed"
      src={embedUrl(src)}
      title={title}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
      className={cn("pk-video-embed aspect-video w-full border-0", className)}
      {...props}
    />
  )
}

export {
  Video,
  VideoMedia,
  VideoControls,
  VideoPlayButton,
  VideoMuteButton,
  VideoFullscreenButton,
  VideoTime,
  VideoSeek,
  VideoSpeed,
  VideoEmbed,
}
