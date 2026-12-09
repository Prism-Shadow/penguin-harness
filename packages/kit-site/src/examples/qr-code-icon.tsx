import { QRCode, QRCodeIcon } from "@prismshadow/penguin-kit"
import { BirdIcon } from "lucide-react"

export function QRCodeIconDemo() {
  return (
    <QRCode value="https://penguin.ooo/download">
      <QRCodeIcon>
        <BirdIcon />
      </QRCodeIcon>
    </QRCode>
  )
}
