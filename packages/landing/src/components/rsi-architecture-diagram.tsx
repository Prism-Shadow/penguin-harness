/**
 * Animated 3-layer architecture flow diagram for `/rsi-api#architecture`, modeled on
 * `docs/rsi-api-architecture.png` (`L1 External Harness -> L2 Thin Adapter -> L3 RSI Platform`):
 * - Blue flow (1, 2, 3): non-blocking observation hooks & local buffer -> `traces.push` -> ack
 * - Sky/cyan flow (4, 5): `rsi_*` isolated store -> frozen Benchmark -> offline `v0 -> v1`
 * - Emerald flow (5, 6): `VerificationProof` 8-step gate -> `skills.push/rollback` -> live skills
 * - Slate dashed flow: inbound platform pull (`traces.list/pull`) -> shared merge rules
 *
 * Reacts live to `level` (`white_box` | `gray_box` | `black_box`) and `activeStep` (`1..6` focus
 * cross-highlighting from the step ledger below). Respects `SitePlaybackButton` and
 * `usePrefersReducedMotion()`.
 */
import { useEffect, useId, useRef, useState } from "react";
import { SitePlaybackButton } from "@prismshadow/penguin-ui/site";
import { S } from "../lib/strings";
import type { AccessLevel, ArchitectureStepId } from "../lib/rsi-api-protocol";
import { usePrefersReducedMotion } from "../lib/reduced-motion";

type FlowTone = "collect" | "optimize" | "writeback" | "pull" | "conditional" | "blocked";

type DiagramNodeId =
  | "harnessRuntime"
  | "observerHook"
  | "sessionsLogs"
  | "liveSkills"
  | "unifiedReader"
  | "tracesPush"
  | "tracesPull"
  | "skillsOps"
  | "receiver"
  | "historyImport"
  | "rsiStore"
  | "frozenBenchmark"
  | "offlineOpt"
  | "proofGate";

type DiagramEdgeId =
  | "realtimeEvents"
  | "historyRead"
  | "readerToPush"
  | "readerToPull"
  | "pushEdge"
  | "pullEdge"
  | "ackEdge"
  | "sameMerge"
  | "freezeEdge"
  | "optimizeEdge"
  | "candidateEdge"
  | "proofEdge"
  | "skillIoEdge";

const STEP_HIGHLIGHTS: Record<
  ArchitectureStepId,
  { nodes: ReadonlySet<DiagramNodeId>; edges: ReadonlySet<DiagramEdgeId> }
> = {
  1: {
    nodes: new Set(["harnessRuntime", "unifiedReader", "tracesPull", "historyImport"]),
    edges: new Set(["readerToPull", "pullEdge"]),
  },
  2: {
    nodes: new Set(["sessionsLogs", "unifiedReader", "tracesPull", "historyImport", "rsiStore"]),
    edges: new Set(["historyRead", "readerToPull", "pullEdge", "sameMerge"]),
  },
  3: {
    nodes: new Set([
      "harnessRuntime",
      "observerHook",
      "unifiedReader",
      "tracesPush",
      "receiver",
      "rsiStore",
    ]),
    edges: new Set(["realtimeEvents", "readerToPush", "pushEdge", "ackEdge"]),
  },
  4: {
    nodes: new Set(["rsiStore", "frozenBenchmark"]),
    edges: new Set(["freezeEdge"]),
  },
  5: {
    nodes: new Set(["liveSkills", "skillsOps", "frozenBenchmark", "offlineOpt"]),
    edges: new Set(["skillIoEdge", "optimizeEdge", "candidateEdge"]),
  },
  6: {
    nodes: new Set(["offlineOpt", "proofGate", "skillsOps", "liveSkills"]),
    edges: new Set(["candidateEdge", "proofEdge", "skillIoEdge"]),
  },
};

const STROKE_BY_TONE: Record<FlowTone, string> = {
  collect: "stroke-brand-600 dark:stroke-brand-400",
  optimize: "stroke-sky-600 dark:stroke-sky-400",
  writeback: "stroke-emerald-600 dark:stroke-emerald-400",
  pull: "stroke-gray-400 dark:stroke-gray-500",
  conditional: "stroke-amber-600 dark:stroke-amber-400",
  blocked: "stroke-red-500 dark:stroke-red-400",
};

const PULSE_BY_TONE: Record<FlowTone, string> = {
  collect: "fill-brand-600 dark:fill-brand-400",
  optimize: "fill-sky-600 dark:fill-sky-400",
  writeback: "fill-emerald-600 dark:fill-emerald-400",
  pull: "fill-gray-500 dark:fill-gray-400",
  conditional: "fill-amber-600 dark:fill-amber-400",
  blocked: "fill-red-500 dark:fill-red-400",
};

const LABEL_FILL_BY_TONE: Record<FlowTone, string> = {
  collect: "fill-brand-700 dark:fill-brand-300",
  optimize: "fill-sky-700 dark:fill-sky-300",
  writeback: "fill-emerald-700 dark:fill-emerald-300",
  pull: "fill-gray-600 dark:fill-gray-400",
  conditional: "fill-amber-700 dark:fill-amber-300",
  blocked: "fill-red-700 dark:fill-red-300",
};

const CJK_RE = /[\u3000-\u9fff\uff00-\uffef]/;

function estimateTextWidth(text: string, bold = false): number {
  let width = 0;
  for (const ch of text) {
    if (CJK_RE.test(ch)) {
      width += bold ? 13.2 : 12.6;
    } else if (/[A-ZMW@]/.test(ch)) {
      width += bold ? 8.4 : 7.8;
    } else {
      width += bold ? 7.4 : 6.8;
    }
  }
  return width;
}

/**
 * CJK-aware line wrapper measuring pixel width at 12px so neither Chinese nor English strings
 * overflow narrow SVG boxes or cylinder rims.
 */
function wrapLinesByPx(text: string, maxPx: number, bold = false, maxLines = 3): string[] {
  if (estimateTextWidth(text, bold) <= maxPx) return [text];

  const pieces: { text: string; joinSpace: boolean }[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (estimateTextWidth(word, bold) <= maxPx || !CJK_RE.test(word)) {
      pieces.push({ text: word, joinSpace: pieces.length > 0 });
      continue;
    }
    const subtokens = word.match(/[\u3000-\u9fff\uff00-\uffef]|[!-~]+/g) ?? [word];
    subtokens.forEach((sub, idx) => {
      pieces.push({ text: sub, joinSpace: idx === 0 && pieces.length > 0 });
    });
  }

  const lines: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const candidate = current
      ? piece.joinSpace
        ? `${current} ${piece.text}`
        : `${current}${piece.text}`
      : piece.text;
    if (
      current === "" ||
      estimateTextWidth(candidate, bold) <= maxPx ||
      lines.length >= maxLines - 1
    ) {
      current = candidate;
    } else {
      lines.push(current);
      current = piece.text;
    }
  }
  if (current) lines.push(current);
  return lines;
}

interface NodeBoxProps {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  line: string;
  boxClass: string;
  titleClass?: string;
  lineClass?: string;
  muted?: boolean;
  dimmed?: boolean;
}

function NodeBox({
  x,
  y,
  w,
  h,
  title,
  line,
  boxClass,
  titleClass = "fill-gray-900 dark:fill-gray-100",
  lineClass = "fill-gray-600 dark:fill-gray-300",
  muted = false,
  dimmed = false,
}: NodeBoxProps) {
  const cx = x + w / 2;
  const maxPx = w - 20;
  const titleLines = wrapLinesByPx(title, maxPx, true, 2);
  const bodyLines = wrapLinesByPx(line, maxPx, false, 3);
  const totalLines = titleLines.length + bodyLines.length;
  const stepY = totalLines >= 5 ? 14 : 15;
  const startY = y + h / 2 - ((totalLines - 1) * stepY) / 2;

  return (
    <g className={`rsi-arch-node ${dimmed ? "rsi-arch-dim" : muted ? "opacity-45" : ""}`}>
      <rect x={x} y={y} width={w} height={h} rx={8} className={boxClass} strokeWidth={1.25} />
      {titleLines.map((part, idx) => (
        <text
          key={`t-${idx}`}
          x={cx}
          y={startY + idx * stepY}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          fontWeight={600}
          className={titleClass}
        >
          {part}
        </text>
      ))}
      {bodyLines.map((part, idx) => (
        <text
          key={`b-${idx}`}
          x={cx}
          y={startY + (titleLines.length + idx) * stepY}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={12}
          className={lineClass}
        >
          {part}
        </text>
      ))}
    </g>
  );
}

interface FlowEdgeProps {
  d: string;
  tone: FlowTone;
  markerEndId: string;
  markerStartId?: string;
  active: boolean;
  dimmed?: boolean;
  still: boolean;
  slow?: boolean;
  durSec?: number;
  beginSec?: number;
  bidirectional?: boolean;
  label?: string;
  labelX?: number;
  labelY?: number;
  maxLabelPx?: number;
  badgeX?: number;
  badgeY?: number;
}

function FlowEdge({
  d,
  tone,
  markerEndId,
  markerStartId,
  active,
  dimmed = false,
  still,
  slow = false,
  durSec = 2.6,
  beginSec = 0,
  bidirectional = false,
  label,
  labelX,
  labelY,
  maxLabelPx = 92,
  badgeX,
  badgeY,
}: FlowEdgeProps) {
  const stroke = STROKE_BY_TONE[tone];
  const pulseFill = PULSE_BY_TONE[tone];
  const labelFill = LABEL_FILL_BY_TONE[tone];
  const dashClass = active ? (slow ? "rsi-arch-dash-slow" : "rsi-arch-dash") : "";
  const lines = label ? wrapLinesByPx(label, maxLabelPx, false, 2) : [];
  const labelBoxH = lines.length > 1 ? 32 : 22;
  const maxLinePx =
    lines.length > 0 ? Math.max(...lines.map((l) => estimateTextWidth(l, false))) : 0;
  const labelBoxW = Math.max(44, Math.ceil(maxLinePx + 16));

  return (
    <g className={`rsi-arch-edge ${dimmed ? "rsi-arch-dim" : active ? "" : "opacity-60"}`}>
      <path
        d={d}
        fill="none"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray={active ? undefined : "4 5"}
        className={`${stroke} ${dashClass}`}
        markerEnd={`url(#${markerEndId})`}
        markerStart={bidirectional && markerStartId ? `url(#${markerStartId})` : undefined}
      />

      {active && !still && !dimmed && (
        <circle r={4} className={`rsi-arch-pulse ${pulseFill}`}>
          <animateMotion
            dur={`${durSec}s`}
            begin={`${beginSec}s`}
            repeatCount="indefinite"
            path={d}
          />
        </circle>
      )}

      {label && labelX !== undefined && labelY !== undefined && (
        <g>
          <rect
            x={labelX - labelBoxW / 2}
            y={labelY - labelBoxH / 2}
            width={labelBoxW}
            height={labelBoxH}
            rx={4}
            className="fill-white/95 stroke-gray-200 dark:fill-gray-950/95 dark:stroke-gray-800"
            strokeWidth={1}
          />
          {lines.map((part, idx) => (
            <text
              key={idx}
              x={labelX}
              y={labelY + (idx - (lines.length - 1) / 2) * 14}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={12}
              fontWeight={500}
              className={labelFill}
            >
              {part}
            </text>
          ))}
        </g>
      )}

      {badgeX !== undefined && badgeY !== undefined && (
        <g>
          <rect
            x={badgeX - 21}
            y={badgeY - 10}
            width={42}
            height={20}
            rx={4}
            className="fill-red-50 stroke-red-300 dark:fill-red-950 dark:stroke-red-700"
            strokeWidth={1}
          />
          <text
            x={badgeX}
            y={badgeY}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={12}
            fontWeight={700}
            className="fill-red-700 dark:fill-red-300"
          >
            501
          </text>
        </g>
      )}
    </g>
  );
}

export function RsiArchitectureDiagram({
  level,
  activeStep = null,
}: {
  level: AccessLevel;
  activeStep?: ArchitectureStepId | null;
}) {
  const A = S.rsiApi.architecture;
  const D = A.diagram;
  const still = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const uid = useId().replace(/:/g, "");

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof svg.pauseAnimations !== "function") return;
    if (paused || still) svg.pauseAnimations();
    else svg.unpauseAnimations();
  }, [paused, still]);

  const isGray = level === "gray_box";
  const isBlack = level === "black_box";

  const hookTone: FlowTone = isBlack ? "blocked" : isGray ? "conditional" : "collect";
  const writeTone: FlowTone = isBlack ? "blocked" : isGray ? "conditional" : "writeback";
  const hookActive = !isBlack;
  const writeActive = !isBlack;

  const focus = activeStep !== null ? STEP_HIGHLIGHTS[activeStep] : null;
  const nodeDimmed = (id: DiagramNodeId) => focus !== null && !focus.nodes.has(id);
  const edgeDimmed = (id: DiagramEdgeId) => focus !== null && !focus.edges.has(id);

  const markerId = (tone: FlowTone, kind: "end" | "start" = "end") => `${uid}-${tone}-${kind}`;

  const legendItems: { tone: FlowTone; label: string; dashed?: boolean }[] = [
    { tone: "collect", label: D.collectFlow },
    { tone: "optimize", label: D.optimizeFlow },
    { tone: "writeback", label: D.writebackFlow },
    { tone: "pull", label: D.inboundPull, dashed: true },
  ];

  const neutralCard = "fill-white stroke-gray-300 dark:fill-gray-950 dark:stroke-gray-700";
  const adapterCard =
    "fill-brand-50/80 stroke-brand-300 dark:fill-brand-950/60 dark:stroke-brand-700";
  const optimizeCard = "fill-sky-50/80 stroke-sky-300 dark:fill-sky-950/60 dark:stroke-sky-700";
  const writeCard = isBlack
    ? "fill-gray-100 stroke-gray-300 dark:fill-gray-900 dark:stroke-gray-700"
    : isGray
      ? "fill-amber-50/80 stroke-amber-300 dark:fill-amber-950/50 dark:stroke-amber-700"
      : "fill-emerald-50/80 stroke-emerald-300 dark:fill-emerald-950/50 dark:stroke-emerald-700";
  const gateCard = isBlack
    ? "fill-gray-100 stroke-gray-300 dark:fill-gray-900 dark:stroke-gray-700"
    : "fill-amber-50/90 stroke-amber-300 dark:fill-amber-950/50 dark:stroke-amber-700";

  const storeTitleLines = wrapLinesByPx(D.rsiStore.title, 124, true, 2);
  const storeBodyLines = wrapLinesByPx(D.rsiStore.line, 124, false, 3);
  const storeTotalLines = storeTitleLines.length + storeBodyLines.length;
  const storeStepY = storeTotalLines >= 5 ? 13 : 14;
  const storeStartY = 128 - ((storeTotalLines - 1) * storeStepY) / 2;

  return (
    <div
      className={`overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950 ${
        paused || still ? "rsi-arch-paused" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-gray-50 px-4 py-2.5 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {legendItems.map((item) => (
            <span
              key={item.label}
              className="inline-flex items-center gap-1.5 text-gray-700 dark:text-gray-200"
            >
              <svg viewBox="0 0 24 8" className="h-2 w-6 shrink-0" aria-hidden="true">
                <line
                  x1={0}
                  y1={4}
                  x2={24}
                  y2={4}
                  strokeWidth={2}
                  strokeDasharray={item.dashed ? "4 3" : undefined}
                  className={STROKE_BY_TONE[item.tone]}
                />
              </svg>
              {item.label}
            </span>
          ))}
          <span className="text-gray-500 dark:text-gray-400">{D.pulseNote}</span>
        </div>
        {!still && (
          <SitePlaybackButton
            paused={paused}
            onPausedChange={setPaused}
            labels={{ pause: D.pause, play: D.play }}
          />
        )}
      </div>

      <div className="overflow-x-auto px-2 py-3 sm:px-4">
        <svg
          ref={svgRef}
          viewBox="0 0 1340 460"
          role="img"
          aria-label={D.ariaLabel}
          className="h-auto w-full min-w-[940px]"
        >
          <defs>
            {(["collect", "optimize", "writeback", "pull", "conditional", "blocked"] as const).map(
              (tone) => (
                <g key={tone}>
                  <marker
                    id={markerId(tone, "end")}
                    viewBox="0 0 8 8"
                    refX={7}
                    refY={4}
                    markerWidth={6}
                    markerHeight={6}
                    orient="auto"
                  >
                    <path d="M0 1 L7 4 L0 7 z" className={PULSE_BY_TONE[tone]} />
                  </marker>
                  <marker
                    id={markerId(tone, "start")}
                    viewBox="0 0 8 8"
                    refX={1}
                    refY={4}
                    markerWidth={6}
                    markerHeight={6}
                    orient="auto"
                  >
                    <path d="M8 1 L1 4 L8 7 z" className={PULSE_BY_TONE[tone]} />
                  </marker>
                </g>
              ),
            )}
          </defs>

          {/* L1 External Harness */}
          <rect
            x={12}
            y={10}
            width={236}
            height={440}
            rx={10}
            className="fill-gray-50 stroke-gray-300 dark:fill-gray-900/70 dark:stroke-gray-700"
            strokeWidth={1.5}
          />
          <path
            d="M12 54 H248 V20 A10 10 0 0 0 238 10 H22 A10 10 0 0 0 12 20 Z"
            className="fill-gray-700 dark:fill-gray-800"
          />
          <text
            x={130}
            y={25}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={13}
            fontWeight={600}
            className="fill-white"
          >
            {D.l1Title}
          </text>
          <text
            x={130}
            y={43}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={12}
            className="fill-gray-200"
          >
            {D.l1Badge}
          </text>

          {/* L2 Thin Adapter */}
          <rect
            x={348}
            y={10}
            width={344}
            height={440}
            rx={10}
            className="fill-brand-50/40 stroke-brand-300 dark:fill-brand-950/20 dark:stroke-brand-800"
            strokeWidth={1.5}
          />
          <path
            d="M348 54 H692 V20 A10 10 0 0 0 682 10 H358 A10 10 0 0 0 348 20 Z"
            className="fill-brand-600 dark:fill-brand-700"
          />
          <text
            x={520}
            y={25}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={13}
            fontWeight={600}
            className="fill-white"
          >
            {D.l2Title}
          </text>
          <text
            x={520}
            y={43}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={12}
            className="fill-brand-100"
          >
            {D.l2Badge}
          </text>

          {/* L3 RSI Platform */}
          <rect
            x={792}
            y={10}
            width={536}
            height={440}
            rx={10}
            className="fill-sky-50/35 stroke-sky-300 dark:fill-sky-950/20 dark:stroke-sky-800"
            strokeWidth={1.5}
          />
          <path
            d="M792 54 H1328 V20 A10 10 0 0 0 1318 10 H802 A10 10 0 0 0 792 20 Z"
            className="fill-sky-700 dark:fill-sky-800"
          />
          <text
            x={1060}
            y={25}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={13}
            fontWeight={600}
            className="fill-white"
          >
            {D.l3Title}
          </text>
          <text
            x={1060}
            y={43}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={12}
            className="fill-sky-100"
          >
            {D.l3Badge}
          </text>

          {/* L1 Nodes */}
          <NodeBox
            x={22}
            y={68}
            w={216}
            h={72}
            title={D.harnessRuntime.title}
            line={D.harnessRuntime.line}
            boxClass={neutralCard}
            dimmed={nodeDimmed("harnessRuntime")}
          />
          <NodeBox
            x={22}
            y={150}
            w={216}
            h={74}
            title={D.observerHook.title}
            line={D.observerHook.line}
            boxClass={neutralCard}
            muted={isBlack}
            dimmed={nodeDimmed("observerHook")}
          />
          <NodeBox
            x={22}
            y={234}
            w={216}
            h={78}
            title={D.sessionsLogs.title}
            line={D.sessionsLogs.line}
            boxClass={neutralCard}
            dimmed={nodeDimmed("sessionsLogs")}
          />
          <NodeBox
            x={22}
            y={342}
            w={216}
            h={90}
            title={D.liveSkills.title}
            line={D.liveSkills.line}
            boxClass={writeCard}
            muted={isBlack}
            dimmed={nodeDimmed("liveSkills")}
          />

          {/* L2 Nodes */}
          <NodeBox
            x={358}
            y={68}
            w={144}
            h={244}
            title={D.unifiedReader.title}
            line={D.unifiedReader.line}
            boxClass={adapterCard}
            dimmed={nodeDimmed("unifiedReader")}
          />
          <NodeBox
            x={520}
            y={68}
            w={162}
            h={104}
            title={D.tracesPush.title}
            line={D.tracesPush.line}
            boxClass={adapterCard}
            muted={isBlack}
            dimmed={nodeDimmed("tracesPush")}
          />
          <NodeBox
            x={520}
            y={208}
            w={162}
            h={104}
            title={D.tracesPull.title}
            line={D.tracesPull.line}
            boxClass={adapterCard}
            dimmed={nodeDimmed("tracesPull")}
          />
          <NodeBox
            x={358}
            y={342}
            w={324}
            h={90}
            title={D.skillsOps.title}
            line={D.skillsOps.line}
            boxClass={writeCard}
            muted={isBlack}
            dimmed={nodeDimmed("skillsOps")}
          />

          {/* L3 Nodes */}
          <NodeBox
            x={802}
            y={68}
            w={152}
            h={104}
            title={D.receiver.title}
            line={D.receiver.line}
            boxClass={adapterCard}
            muted={isBlack}
            dimmed={nodeDimmed("receiver")}
          />
          <NodeBox
            x={802}
            y={208}
            w={152}
            h={104}
            title={D.historyImport.title}
            line={D.historyImport.line}
            boxClass={adapterCard}
            dimmed={nodeDimmed("historyImport")}
          />

          {/* L3 Cylinder: rsi_* store */}
          <g className={`rsi-arch-node ${nodeDimmed("rsiStore") ? "rsi-arch-dim" : ""}`}>
            <path
              d="M992 80 V160 A71 12 0 0 0 1134 160 V80 Z"
              className={optimizeCard}
              strokeWidth={1.25}
            />
            <ellipse
              cx={1063}
              cy={80}
              rx={71}
              ry={12}
              className={optimizeCard}
              strokeWidth={1.25}
            />
            {storeTitleLines.map((part, idx) => (
              <text
                key={`st-${idx}`}
                x={1063}
                y={storeStartY + idx * storeStepY}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={12}
                fontWeight={600}
                className="fill-gray-900 dark:fill-gray-100"
              >
                {part}
              </text>
            ))}
            {storeBodyLines.map((part, idx) => (
              <text
                key={`sb-${idx}`}
                x={1063}
                y={storeStartY + storeTitleLines.length * storeStepY + idx * storeStepY}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={12}
                className="fill-gray-600 dark:fill-gray-300"
              >
                {part}
              </text>
            ))}
          </g>

          <NodeBox
            x={1182}
            y={68}
            w={136}
            h={104}
            title={D.frozenBenchmark.title}
            line={D.frozenBenchmark.line}
            boxClass={optimizeCard}
            dimmed={nodeDimmed("frozenBenchmark")}
          />
          <NodeBox
            x={1182}
            y={208}
            w={136}
            h={104}
            title={D.offlineOpt.title}
            line={D.offlineOpt.line}
            boxClass={optimizeCard}
            dimmed={nodeDimmed("offlineOpt")}
          />
          <NodeBox
            x={958}
            y={342}
            w={210}
            h={90}
            title={D.proofGate.title}
            line={D.proofGate.line}
            boxClass={gateCard}
            muted={isBlack}
            dimmed={nodeDimmed("proofGate")}
          />

          {/* Animated Edges */}
          <FlowEdge
            d="M238 187 H358"
            tone={hookTone}
            markerEndId={markerId(hookTone)}
            active={hookActive}
            dimmed={edgeDimmed("realtimeEvents")}
            still={still}
            durSec={2.1}
            label={D.realtimeEvents}
            labelX={298}
            labelY={164}
            maxLabelPx={84}
          />
          <FlowEdge
            d="M238 273 H358"
            tone="collect"
            markerEndId={markerId("collect")}
            active
            dimmed={edgeDimmed("historyRead")}
            still={still}
            durSec={2.4}
            beginSec={0.3}
            label={D.historyRead}
            labelX={298}
            labelY={295}
            maxLabelPx={84}
          />
          <FlowEdge
            d="M502 120 H520"
            tone={hookTone}
            markerEndId={markerId(hookTone)}
            active={hookActive}
            dimmed={edgeDimmed("readerToPush")}
            still={still}
            durSec={1.6}
          />
          <FlowEdge
            d="M502 260 H520"
            tone="collect"
            markerEndId={markerId("collect")}
            active
            dimmed={edgeDimmed("readerToPull")}
            still={still}
            durSec={1.6}
            beginSec={0.5}
          />
          <FlowEdge
            d="M682 120 H802"
            tone={hookTone}
            markerEndId={markerId(hookTone)}
            active={hookActive}
            dimmed={edgeDimmed("pushEdge")}
            still={still}
            durSec={2.2}
            beginSec={0.4}
            label={D.pushEdge}
            labelX={742}
            labelY={96}
            maxLabelPx={84}
            badgeX={isBlack ? 742 : undefined}
            badgeY={isBlack ? 142 : undefined}
          />
          <FlowEdge
            d="M802 260 H682"
            tone="pull"
            markerEndId={markerId("pull")}
            active
            dimmed={edgeDimmed("pullEdge")}
            still={still}
            slow
            durSec={3.0}
            label={D.pullEdge}
            labelX={742}
            labelY={284}
            maxLabelPx={84}
          />
          <FlowEdge
            d="M954 120 H992"
            tone={hookTone}
            markerEndId={markerId(hookTone)}
            active={hookActive}
            dimmed={edgeDimmed("ackEdge")}
            still={still}
            durSec={1.5}
            label={D.ackEdge}
            labelX={973}
            labelY={92}
            maxLabelPx={48}
          />
          <FlowEdge
            d="M954 260 H1063 V172"
            tone="pull"
            markerEndId={markerId("pull")}
            active
            dimmed={edgeDimmed("sameMerge")}
            still={still}
            slow
            durSec={2.8}
            beginSec={0.6}
            label={D.sameMerge}
            labelX={1030}
            labelY={284}
            maxLabelPx={104}
          />
          <FlowEdge
            d="M1134 120 H1182"
            tone="optimize"
            markerEndId={markerId("optimize")}
            active
            dimmed={edgeDimmed("freezeEdge")}
            still={still}
            durSec={1.8}
            beginSec={0.2}
            label={D.freezeEdge}
            labelX={1158}
            labelY={88}
            maxLabelPx={68}
          />
          <FlowEdge
            d="M1250 172 V208"
            tone="optimize"
            markerEndId={markerId("optimize")}
            active
            dimmed={edgeDimmed("optimizeEdge")}
            still={still}
            durSec={1.6}
            beginSec={0.4}
            label={D.optimizeEdge}
            labelX={1250}
            labelY={190}
            maxLabelPx={116}
          />
          <FlowEdge
            d="M1250 312 V387 H1168"
            tone="optimize"
            markerEndId={markerId("optimize")}
            active
            dimmed={edgeDimmed("candidateEdge")}
            still={still}
            durSec={2.3}
            beginSec={0.7}
            label={D.candidateEdge}
            labelX={1250}
            labelY={350}
            maxLabelPx={92}
          />
          <FlowEdge
            d="M958 387 H682"
            tone={writeTone}
            markerEndId={markerId(writeTone)}
            active={writeActive}
            dimmed={edgeDimmed("proofEdge")}
            still={still}
            durSec={2.5}
            beginSec={0.9}
            label={D.proofEdge}
            labelX={742}
            labelY={362}
            maxLabelPx={108}
            badgeX={isBlack ? 742 : undefined}
            badgeY={isBlack ? 410 : undefined}
          />
          <FlowEdge
            d="M358 387 H238"
            tone={writeTone}
            markerEndId={markerId(writeTone)}
            markerStartId={markerId(writeTone, "start")}
            bidirectional
            active={writeActive}
            dimmed={edgeDimmed("skillIoEdge")}
            still={still}
            durSec={2.2}
            beginSec={1.1}
            label={D.skillIoEdge}
            labelX={298}
            labelY={358}
            maxLabelPx={88}
            badgeX={isBlack ? 298 : undefined}
            badgeY={isBlack ? 410 : undefined}
          />
        </svg>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-gray-200 bg-amber-50/70 px-4 py-2.5 text-xs dark:border-gray-800 dark:bg-amber-400/[0.06]">
        <span className="font-semibold text-amber-800 dark:text-amber-300">{D.redlinesTitle}</span>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-gray-700 dark:text-gray-200">
          {D.redlines.map((item) => (
            <li key={item} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400"
              />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
