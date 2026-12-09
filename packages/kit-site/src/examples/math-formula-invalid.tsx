import { MathFormula } from "@prismshadow/penguin-kit"

export function MathFormulaInvalid() {
  return (
    <p className="max-w-md text-[15px] leading-7">
      This formula does not parse, so its source shows: <MathFormula>{"\\frac{1}{"}</MathFormula>
    </p>
  )
}
