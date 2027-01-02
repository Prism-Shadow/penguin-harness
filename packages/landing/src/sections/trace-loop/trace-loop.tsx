/** The RSI Loop: its title and its figure, one screen high. */
import { Phrases } from "../../components/phrases";
import { S } from "../../lib/strings";
import { LoopFigure } from "./figure";
import "./trace-loop.css";

export function TraceLoop() {
  return (
    <section id="rsi-loop" className="tl">
      <div id="self-evolution" className="section-anchor" />
      <div id="rsi" className="section-anchor" />
      <h2 className="look-title">
        <Phrases>{S.rsiLoop.title}</Phrases>
      </h2>
      <LoopFigure />
    </section>
  );
}
