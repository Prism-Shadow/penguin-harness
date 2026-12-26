import { MathFormula } from "@prismshadow/penguin-kit"

export function MathFormulaInvalid() {
  return (
    <p className="max-w-md leading-7">
      The decay term is <MathFormula>{"\\frac{1}{"}</MathFormula>
    </p>
  )
}
