/**
 * The polar scene the loop plays on: a low sun behind the cards, icebergs on the horizon and the
 * ice in front. Flat shapes only; its colours are in rsi-loop.css.
 */
export function Polar() {
  return (
    <svg
      className="polar"
      viewBox="0 0 1200 640"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <circle className="polar-halo" cx="720" cy="230" r="300" />
      <circle className="polar-sun" cx="720" cy="230" r="216" />
      <path
        className="polar-far"
        d="M0 330 60 268 104 292 188 206 236 252 286 236 372 336ZM812 336 884 246 932 270 1010 150 1062 214 1096 196 1200 300V336Z"
      />
      <path
        className="polar-far-shade"
        d="M188 206 236 252 286 236 372 336H232L240 286ZM1010 150 1062 214 1096 196 1200 300V336H1040L1052 262Z"
      />
      <path
        className="polar-near"
        d="M0 344 0 300 38 276 92 318 128 304 170 344ZM986 344 1058 274 1098 300 1146 250 1200 290V344Z"
      />
      <path
        className="polar-near-shade"
        d="M38 276 92 318 128 304 170 344H64L70 316ZM1146 250 1200 290V344H1128L1140 304Z"
      />
      <path className="polar-sea" d="M0 336H1200V420H0Z" />
      <path className="polar-glint" d="M70 362h70M196 382h110M930 360h96M1070 384h84" />
      <path
        className="polar-ice"
        d="M0 398 150 376 330 392 520 372 760 388 960 370 1200 394V640H0Z"
      />
      <path className="polar-ice-low" d="M0 540 210 500 460 524 700 496 930 520 1200 488V640H0Z" />
      <path
        className="polar-crack"
        d="M96 470l64 14 40-10M1010 446l54 18 62-6M880 590l70-14 46 12"
      />
    </svg>
  );
}
