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
