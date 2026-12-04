/**
 * The RSI API mark, sibling to AMSP (`components/amsp-mark.tsx`) and MMSP: the same 32-unit square
 * of four 16-unit tiles with no gap, outer corners rounded at 7, and the two site blues (#4285f4
 * and #0b57d0). Where MMSP pairs blue with black on the main diagonal and AMSP sets its bright
 * blue on the anti-diagonal, RSI API sets bright blue on the main diagonal (`R` top-left and the
 * closed-loop verification mark bottom-right) and deep blue on `S` and `I`, overlapping the inner
 * seam by half a unit so no hairline shows on light backgrounds.
 */
export function RsiApiMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <g fill="#0b57d0">
        <path d="M15.5 0H25a7 7 0 0 1 7 7v9.5H15.5Z" />
        <path d="M0 15.5h16.5V32H7a7 7 0 0 1-7-7Z" />
      </g>
      <path d="M0 16V7a7 7 0 0 1 7-7h9v16Z" fill="#4285f4" />
      <path d="M16 16h16v9a7 7 0 0 1-7 7h-9Z" fill="#4285f4" />
      <g
        fill="#fff"
        fontFamily="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
        fontSize="10.5"
        fontWeight="700"
        textAnchor="middle"
        dominantBaseline="central"
      >
        <text x="8.5" y="8.5">
          R
        </text>
        <text x="23.5" y="8.5">
          S
        </text>
        <text x="8.5" y="23.5">
          I
        </text>
      </g>
      <g fill="none" stroke="#fff" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M27.4 25.75A4.5 4.5 0 1 1 26.95 20.6M25.2 20.6h1.75v-1.75" />
        <path d="M21.6 23.6l1.3 1.3 2.5-2.6" />
      </g>
    </svg>
  );
}
