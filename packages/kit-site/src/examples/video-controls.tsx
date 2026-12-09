import { Video, VideoControls, VideoMedia, VideoPlayButton, VideoSeek, VideoTime } from "@prismshadow/penguin-kit"

export function VideoControlsDemo() {
  return (
    <Video className="w-full max-w-md">
      <VideoMedia src="/videos/sample.mp4" preload="metadata" loop muted />
      <VideoControls>
        <VideoPlayButton />
        <VideoSeek />
        <VideoTime />
      </VideoControls>
    </Video>
  )
}
