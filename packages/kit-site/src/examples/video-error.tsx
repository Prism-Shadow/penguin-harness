import { Video, VideoControls, VideoMedia } from "@prismshadow/penguin-kit"

export function VideoError() {
  return (
    <Video className="aspect-video w-full max-w-md">
      <VideoMedia src="/videos/missing.mp4" poster="/videos/sample-poster.jpg" aria-label="Session replay" />
      <VideoControls />
    </Video>
  )
}
