import { MathFormula } from "@prismshadow/penguin-kit"

export function MathFormulaBlock() {
  return (
    <MathFormula variant="block" className="w-full max-w-md">
      {"\\mathrm{Attention}(Q, K, V) = \\mathrm{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right)V"}
    </MathFormula>
  )
}
