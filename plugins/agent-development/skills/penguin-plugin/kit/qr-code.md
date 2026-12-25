# QR Code

Encodes a link or a token as a QR code, with an optional logo and an overlay once expired.

Import from `@prismshadow/penguin-kit`: `QRCode`, `QRCodeIcon`, `QRCodeOverlay`.

## Props

- **QRCode** `value: string`, `level?: "H" | "L" | "M" | "Q"`

## Usage

```tsx
import { QRCode, QRCodeIcon, QRCodeOverlay } from "@prismshadow/penguin-kit"
```

```tsx
<QRCode value="https://penguin.ooo/pair?code=7F3A-9C2B" />
```

## Composition

```text
QRCode
├── QRCodeIcon
└── QRCodeOverlay
```
