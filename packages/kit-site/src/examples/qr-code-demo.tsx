import { QRCode } from "@prismshadow/penguin-kit"

import { phonePairing } from "../blocks/demo-data"

export function QRCodeDemo() {
  return <QRCode value={phonePairing.url(phonePairing.code)} aria-label="Pairing code for your phone" />
}
