/**
 * The scene the window stands on: icebergs on a navy sea, and the ice in front, which has the
 * page's own colour, so the stage runs into the page below it. Flat shapes only. The two sides are
 * drawn apart and keep to their edges, so what stands beside the window is on screen at any width;
 * behind the window every line that crosses from one to the other is level.
 */
export function Scene() {
  return (
    <div className="scene" aria-hidden="true">
      <svg viewBox="0 0 960 680" preserveAspectRatio="xMinYMax slice">
        <path
          className="scene-far"
          d="M0 176 34 138 62 160 112 62 160 128 188 108 262 206 310 150 372 214 430 340H0Z"
        />
        <path
          className="scene-far-shade"
          d="M112 62 160 128 188 108 262 206 310 150 372 214 430 340H214L176 214 132 164Z"
        />
        <path className="scene-near" d="M0 248 22 226 58 262 92 214 148 292 206 274 254 340H0Z" />
        <path className="scene-near-shade" d="M92 214 148 292 206 274 254 340H112L118 278Z" />
        <path className="scene-sea" d="M0 336H960V680H0Z" />
        <path className="scene-mirror" d="M0 336H254L206 372 148 362 92 410 58 380 22 402 0 388Z" />
        <path className="scene-glint" d="M24 432h84M136 450h40M300 420h60M262 520h84" />
        <path className="scene-floe" d="M26 486 54 468h70l32 16-24 16H48Z" />
        <path className="scene-floe-side" d="M26 486l22 14h84l24-16-16 28H58Z" />
        <path className="scene-ice" d="M0 556C60 540 120 566 200 568H960V680H0Z" />
      </svg>
      <svg viewBox="0 0 960 680" preserveAspectRatio="xMaxYMax slice">
        <path
          className="scene-far"
          d="M540 340 604 224 650 252 700 172 762 236 806 200 862 104 902 156 930 136 960 172V340Z"
        />
        <path
          className="scene-far-shade"
          d="M862 104 902 156 930 136 960 172V340H880L888 226 848 178ZM700 172 762 236 790 340H716L722 244Z"
        />
        <path
          className="scene-near"
          d="M716 340 770 286 812 304 868 226 908 270 938 246 960 268V340Z"
        />
        <path className="scene-near-shade" d="M868 226 908 270 938 246 960 268V340H880L890 284Z" />
        <path className="scene-sea" d="M0 336H960V680H0Z" />
        <path
          className="scene-mirror"
          d="M716 336H960V382L938 396 908 378 868 406 812 358 770 368Z"
        />
        <path className="scene-glint" d="M852 438h76M790 456h36M606 430h64M650 516h50" />
        <path className="scene-floe" d="M808 500 836 484h74l28 12-22 18h-86Z" />
        <path className="scene-floe-side" d="M808 500l22 14h86l22-18-14 28H838Z" />
        <path className="scene-ice" d="M0 568H740C810 566 880 536 960 550V680H0Z" />
      </svg>
    </div>
  );
}
