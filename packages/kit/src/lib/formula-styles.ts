/**
 * KaTeX's style sheet, for a host whose Markdown grammar draws formulas itself: `MathFormula` loads
 * the sheet with KaTeX, and such a grammar draws no `MathFormula`. Without the sheet every formula
 * stands there twice, once typeset and once as KaTeX's hidden copy for screen readers.
 */
import "katex/dist/katex.min.css"
