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
