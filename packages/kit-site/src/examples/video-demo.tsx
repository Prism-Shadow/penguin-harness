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
