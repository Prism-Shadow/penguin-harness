import { Video, VideoControls, VideoMedia, VideoPlayButton, VideoSeek, VideoTime } from "@prismshadow/penguin-kit"

export function VideoControlsDemo() {
  return (
    <Video className="w-full max-w-md">
      <VideoMedia
        src="/videos/sample.mp4"
        poster="/videos/sample-poster.jpg"
        preload="metadata"
        loop
        muted
        aria-label="Session replay"
      />
      <VideoControls>
        <VideoPlayButton />
        <VideoSeek />
        <VideoTime />
      </VideoControls>
    </Video>
  )
}
