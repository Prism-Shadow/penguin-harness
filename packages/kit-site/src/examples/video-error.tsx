import { Video, VideoControls, VideoMedia } from "@prismshadow/penguin-kit"

export function VideoError() {
  return (
    <Video className="aspect-video w-full max-w-md">
      <VideoMedia src="/videos/missing.mp4" />
      <VideoControls />
    </Video>
  )
}
