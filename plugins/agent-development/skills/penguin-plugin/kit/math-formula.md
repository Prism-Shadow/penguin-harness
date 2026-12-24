# Math Formula

Typesets a TeX formula with KaTeX, inline or on its own line.

Import from `@prismshadow/penguin-kit`: `MathFormula`, `mathFormulaVariants`.

## Props

- **MathFormula** `variant?: "block" | "inline"`

## Usage

```tsx
import { MathFormula } from "@prismshadow/penguin-kit"
```

```tsx
<MathFormula>{"e^{i\\pi} + 1 = 0"}</MathFormula>
```

`\href`, `\url` and `\includegraphics` are disabled and sizes are capped, so a formula from a model can’t add links or images or blow up the layout.

## A whole example

```tsx
import { MathFormula } from "@prismshadow/penguin-kit"

export function MathFormulaDemo() {
  return (
    <div className="flex w-full max-w-md flex-col gap-4 text-[15px]">
      <p>
        The softmax of a score <MathFormula>{"z_i"}</MathFormula> is
      </p>
      <MathFormula variant="block">{"\\sigma(z)_i = \\frac{e^{z_i}}{\\sum_{j=1}^{K} e^{z_j}}"}</MathFormula>
    </div>
  )
}
```
