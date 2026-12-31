/**
 * A car at a garage entrance and its plate, the chip the model runs on, and two readings of the
 * plate: the first version misreads a character, the evolved one has it right.
 */
import { SiteGlyph, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { useCasesCopy } from "../strings";
import {
  after,
  ProductWindow,
  Reveal,
  WindowBar,
} from "../../../components/product-window/product-window";
import "./plate.css";

const PINS = [22, 34, 46, 58];

export function PlatePicture({ step }: { step: number }) {
  const T = useCasesCopy().plate.art;
  return (
    <div className="plate">
      <Reveal on={step >= 1} className="plate-photo">
        <ProductWindow>
          <WindowBar>{T.photo}</WindowBar>
          <Car text={T.plate} scanned={step >= 2} />
        </ProductWindow>
      </Reveal>
      <div className="plate-side">
        <Reveal on={step >= 1} className="plate-model">
          <div className="plate-samples">
            {[0, 1, 2].map((i) => (
              <i key={i} data-in={step >= 1} style={after(500 + i * 260)}>
                <b />
                <b />
                <b />
              </i>
            ))}
          </div>
          <svg viewBox="0 0 80 80" className="plate-chip" data-on={step >= 2}>
            {PINS.map((at) => (
              <path key={at} d={`M${at} 4v72M4 ${at}h72`} />
            ))}
            <rect x="12" y="12" width="56" height="56" rx="8" />
            <text x="40" y="46">
              CPU
            </text>
          </svg>
        </Reveal>
        <Reading on={step >= 3} label={T.first} text={T.misread} truth={T.plate} />
        <Reading
          on={step >= 5}
          label={T.evolved}
          text={T.plate}
          truth={T.plate}
          corrected={T.misread}
          turning={step >= 4}
        />
      </div>
    </div>
  );
}

/** One version's reading, a cell per character; a wrong one is red, one put right is green. */
function Reading({
  on,
  label,
  text,
  truth,
  corrected,
  turning,
}: {
  on: boolean;
  label: string;
  text: string;
  truth: string;
  corrected?: string;
  /** The evolved version's mark: turns once while the model works on itself. */
  turning?: boolean;
}) {
  return (
    <Reveal on={on || turning === true} className="plate-reading">
      <p>
        {turning !== undefined && (
          <span className="plate-evolve" data-on={turning}>
            <SiteGlyph name="refresh" strokeWidth={2.4} />
          </span>
        )}
        {label}
      </p>
      <div>
        {[...text].map((char, i) => (
          <span
            key={i}
            data-on={on}
            data-mark={
              char !== truth[i]
                ? "wrong"
                : corrected !== undefined && corrected[i] !== char
                  ? "right"
                  : undefined
            }
            style={after(150 + i * 90)}
          >
            <b>{char}</b>
          </span>
        ))}
      </div>
    </Reveal>
  );
}

/** The car from behind. Its plate has the shape and colours of the reader's own country's. */
function Car({ text, scanned }: { text: string; scanned: boolean }) {
  const chinese = useSiteLocale().locale === "zh";
  const w = chinese ? 116 : 104;
  const h = chinese ? 37 : 50;
  const top = 158 - h / 2;
  return (
    <svg viewBox="0 0 320 240" preserveAspectRatio="xMidYMax slice" className="plate-scene">
      <path className="plate-wall" d="M-80 0h480v196h-480z" />
      <path className="plate-pillar" d="M-80 0h96v196h-96zM304 0h96v196h-96zM-80 0h480v22h-480z" />
      <path className="plate-road" d="M-80 196h480v64h-480z" />
      <rect className="plate-tire" x="58" y="180" width="38" height="36" rx="9" />
      <rect className="plate-tire" x="224" y="180" width="38" height="36" rx="9" />
      <path
        className="plate-body"
        d="M84 98 104 54q5-10 17-10h78q12 0 17 10l20 44q26 6 30 26l3 56q0 16-16 16H67q-16 0-16-16l3-56q4-20 30-26z"
      />
      <path className="plate-glass" d="M101 96 116 62q3-6 10-6h68q7 0 10 6l15 34z" />
      <path className="plate-lamp" d="M60 108h36l6 18H57zM260 108h-36l-6 18h45z" />
      <path className="plate-bumper" d="M52 186h216v6q-2 10-14 10H66q-12 0-14-10z" />
      <g className={chinese ? "plate-cn" : "plate-us"}>
        <rect x={160 - w / 2} y={top} width={w} height={h} rx="5" />
        {!chinese && <path d={`M${160 - w / 2 + 3} ${top + 9}h${w - 6}`} />}
        <text x="160" y={chinese ? 167 : 171} textLength={w - 14} lengthAdjust="spacingAndGlyphs">
          {text}
        </text>
      </g>
      <path
        className="plate-scan"
        data-on={scanned}
        d={corners(160 - w / 2 - 10, top - 10, w + 20, h + 20)}
      />
    </svg>
  );
}

/** Four corner brackets around a box. */
function corners(x: number, y: number, w: number, h: number): string {
  const a = 14;
  return [
    `M${x} ${y + a}v-${a}h${a}`,
    `M${x + w - a} ${y}h${a}v${a}`,
    `M${x + w} ${y + h - a}v${a}h-${a}`,
    `M${x + a} ${y + h}h-${a}v-${a}`,
  ].join("");
}
