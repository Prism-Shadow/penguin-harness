/**
 * A ```mermaid fence drawn as a diagram.
 *
 * Mermaid is large, so it is not part of any bundle that does not draw a diagram: the first
 * diagram imports it, and every later one reuses that load. A source that carries configuration or
 * a link (mermaid-source.ts) is never handed to Mermaid. Mermaid then runs strict
 * (mermaid-theme.ts): no scripts, no click handlers, labels sanitised.
 *
 * Each render takes an id of its own — Mermaid builds the SVG in a scratch element under that id
 * and scopes the diagram's stylesheet to it, so two diagrams, or one drawn twice, never share
 * one. A diagram that fails to draw falls back to its source with a notice naming the error. A drawn diagram keeps a toggle that shows its source under it.
 *
 * The drawing sits in a box — the md radius, the surface fill, a padding wider than the radius —
 * and arrives under `data-reveal` when it replaces its placeholder.
 *
 * While the text streams the block is a quiet placeholder of the same box; it draws once, on the settle.
 */
import { useEffect, useMemo, useState } from "react";
import { useUiStrings } from "../../../strings";
import { Button } from "../../actions/button/button";
import { Notice } from "../../feedback/notice/notice";
import { ICONS } from "../../icons/icons";
import { CodeBlock } from "../code-block/code-block";
import { MERMAID_CONFIG } from "./mermaid-theme";
import { mermaidRefusal } from "./mermaid-source";
import "./mermaid.css";

/** The library's API, named from its default export so no named type export is relied on. */
type Mermaid = (typeof import("mermaid"))["default"];

let loading: Promise<Mermaid> | null = null;

/** Mermaid, imported and configured on first use; a failed import is retried next time. */
function loadMermaid(): Promise<Mermaid> {
  loading ??= import("mermaid").then(
    ({ default: mermaid }) => {
      // A copy: `initialize` writes the computed theme back into the object it is handed.
      mermaid.initialize({
        ...MERMAID_CONFIG,
        themeVariables: { ...MERMAID_CONFIG.themeVariables },
      });
      return mermaid;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

let renders = 0;

/** The diagram's SVG markup; rejects with Mermaid's own error when the source does not draw. */
async function renderMermaid(source: string): Promise<string> {
  const mermaid = await loadMermaid();
  renders += 1;
  const id = `mermaid-${renders}`;
  try {
    const { svg } = await mermaid.render(id, source);
    return svg;
  } finally {
    // A failed render can leave its scratch element behind under the page's body.
    if (typeof document !== "undefined") {
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
    }
  }
}

/** An error in one line, cut to a length a notice can hold. */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const line = message.trim().split("\n", 1)[0] ?? "";
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

/** Stands in for the drawing until there is one. */
function Pending({ label }: { label: string }) {
  return (
    <div
      aria-busy="true"
      className="mermaid-block my-3 rounded-md border border-dashed border-line px-3 py-2 text-xs text-fg-muted"
    >
      {label}
    </div>
  );
}

type DrawState = { source: string; svg: string } | { source: string; error: string };

function MermaidDiagram({ source }: { source: string }) {
  const strings = useUiStrings().diagram;
  const refusal = useMemo(() => mermaidRefusal(source), [source]);
  const [drawn, setDrawn] = useState<DrawState>();
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (refusal !== undefined) return;
    let alive = true;
    renderMermaid(source).then(
      (svg) => {
        if (alive) setDrawn({ source, svg });
      },
      (error: unknown) => {
        if (alive) setDrawn({ source, error: messageOf(error) });
      },
    );
    return () => {
      alive = false;
    };
  }, [source, refusal]);

  // Only this source's drawing counts; a stale one from before a source change is not shown.
  const current = drawn?.source === source ? drawn : undefined;
  const svg = current !== undefined && "svg" in current ? current.svg : undefined;
  // The markup is Mermaid's, from a source the model wrote: under `securityLevel: "strict"`
  // Mermaid passes its SVG through DOMPurify before returning it, so it carries no script, no
  // event handler and no link, and the source never reached Mermaid with a directive or a click.
  // Held stable: React compares this prop by identity and rebuilds the SVG whenever it changes,
  // which would drop a selection inside the diagram on any re-render around it.
  const html = useMemo(() => (svg === undefined ? undefined : { __html: svg }), [svg]);

  const problem = refusal ?? (current !== undefined && "error" in current ? current.error : null);
  if (problem !== null) {
    return (
      <div className="mermaid-block my-3">
        <Notice tone="attention" variant="inline" glyph={ICONS.alertCircle}>
          {strings.cannotShow(problem)}
        </Notice>
        <CodeBlock language="mermaid" code={source} />
      </div>
    );
  }
  if (html === undefined) return <Pending label={strings.name} />;
  return (
    <figure className="mermaid-block my-3" aria-label={strings.name} data-reveal>
      {/* The diagram's stylesheet knocks a label out of the line under it in the canvas colour,
          written for a diagram on the page; inside the box, the canvas is the box's fill. */}
      <div
        className="overflow-x-auto rounded-md border border-line bg-surface px-4 py-3 [--ui-canvas:var(--ui-surface)] [&>svg]:mx-auto"
        dangerouslySetInnerHTML={html}
      />
      <div className="mt-1 flex justify-end">
        <Button
          variant="ghost"
          size="xs"
          aria-pressed={showSource}
          onClick={() => setShowSource((shown) => !shown)}
        >
          {strings.showSource}
        </Button>
      </div>
      {showSource && <CodeBlock language="mermaid" code={source} />}
    </figure>
  );
}

export interface MermaidBlockProps {
  /** The fence's body: the diagram's source. */
  source: string;
  /** The reply is still arriving: show the placeholder, draw nothing. */
  streaming?: boolean;
}

export function MermaidBlock({ source, streaming = false }: MermaidBlockProps) {
  const strings = useUiStrings().diagram;
  if (streaming) return <Pending label={strings.composing} />;
  return <MermaidDiagram source={source} />;
}
