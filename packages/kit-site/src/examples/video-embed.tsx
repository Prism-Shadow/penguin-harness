import { VideoEmbed } from "@prismshadow/penguin-kit"

export function VideoEmbedDemo() {
  return (
    <VideoEmbed
      src="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
      title="Product tour"
      className="w-full max-w-xl"
    />
  )
}
