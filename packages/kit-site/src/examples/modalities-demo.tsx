import { Modalities } from "@prismshadow/penguin-kit"

export function ModalitiesDemo() {
  return (
    <div className="flex flex-col items-start gap-4">
      <Modalities kinds={["text", "image", "video", "audio", "file"]} />
      <Modalities kinds={["image", "audio"]} />
    </div>
  )
}
