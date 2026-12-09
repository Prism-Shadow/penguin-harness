import { QRCode } from "@prismshadow/penguin-kit"

export function QRCodeDemo() {
  return <QRCode value="https://penguin.ooo/pair?code=7F3A-9C2B" aria-label="Pairing code for your phone" />
}
