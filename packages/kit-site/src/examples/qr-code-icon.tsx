import { QRCode, QRCodeIcon } from "@prismshadow/penguin-kit"
import { BirdIcon } from "lucide-react"

import { downloadUrl } from "../blocks/demo-data"

export function QRCodeIconDemo() {
  return (
    <QRCode value={downloadUrl}>
      <QRCodeIcon>
        <BirdIcon />
      </QRCodeIcon>
    </QRCode>
  )
}
