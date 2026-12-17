import { MathFormula } from "@prismshadow/penguin-kit"

export function MathFormulaInline() {
  return (
    <p className="max-w-md text-[15px] leading-7">
      A cache hit costs <MathFormula>{"0.1\\times"}</MathFormula> the input price, so a prompt read{" "}
      <MathFormula>{"n"}</MathFormula> times costs <MathFormula>{"1.25 + 0.1(n-1)"}</MathFormula>{" "}
      times one uncached read.
    </p>
  )
}
