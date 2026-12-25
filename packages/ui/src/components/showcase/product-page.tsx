/**
 * A product page's parts: how one thing of a showcase presents itself in full — a plugin's
 * detail in the Web App (a layer over the market) and its page on the public site.
 *
 * - `ProductHero`: the name, the one line, the tags, the actions and a line of facts beside the
 *   cover. On a narrow column an app leads with its actions, a catalog with its cover.
 * - `ProductGallery`: the screenshots in a scrolling row or a wrapping grid. Each opens large
 *   (the host decides how: a lightbox in the app, the picture itself on the site).
 * - `ProductSection`: a titled, ruled section — what it does, what it installs, how to start,
 *   the README.
 * - `ProductParts`: what the thing installs, one ruled row each: a mark, the name, its kind, a
 *   line of description, and an action where the host has one (open a workbench).
 * - `ProductPrompt`: the quick start's prompt, set apart as something to send, with the action
 *   that sends or copies it.
 * - `ProductColumns`: the sections beside a narrow column of facts, which drops under them on a
 *   narrow page.
 *
 * Structure and look only (showcase.css): every word, mark and control is the caller's. The
 * hero is a `ui-showcase` host (hooks.ts); the other parts name themselves in `data-part`.
 */
import {
  useState,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from "react";

/** Decorates the artwork at its own size, for example with a download indicator. */
export type ShowcaseTileWrapper = (tile: ReactNode) => ReactNode;

export interface ProductHeroProps {
  /** An app groups the icon, name and summary, with its actions before any preview. */
  layout?: "catalog" | "app";
  /** The cover (`Cover`), omitted when the icon already represents the app. */
  cover?: ReactNode;
  /** A screenshot promoted from the gallery keeps its caption and opens at full size. */
  preview?: { shot: ProductShot; fallback: ReactNode; onOpen: () => void };
  /** The thing's own mark beside its name (an icon tile). */
  lead?: ReactNode;
  /** A short label above the catalog title or beside the app name. */
  eyebrow?: ReactNode;
  title: string;
  /** The id behind a display name (the package), under the name in code type. */
  subtitleCode?: string;
  /** The one line. */
  tagline: string;
  tags?: ReactNode[];
  /** The primary action first. */
  actions?: ReactNode;
  /** Decorate the heading icon without changing artwork used for previews. */
  wrapTile?: ShowcaseTileWrapper | undefined;
  /** One line of facts: version, author, licence. */
  facts?: ReactNode;
  /** The heading's level: 1 on a page of its own, 2 inside a dialog that is already titled. */
  level?: 1 | 2;
  /** The heading's id, for the dialog it names. */
  titleId?: string;
}

export function ProductHero({
  layout = "catalog",
  cover,
  preview,
  lead,
  eyebrow,
  title,
  subtitleCode,
  tagline,
  tags,
  actions,
  wrapTile,
  facts,
  level = 1,
  titleId,
}: ProductHeroProps) {
  const Title = level === 1 ? "h1" : "h2";
  const app = layout === "app";
  const selection = eyebrow !== undefined && <p className="showcase-eyebrow">{eyebrow}</p>;
  const summary = <p className="showcase-product-tagline">{tagline}</p>;
  const controls = actions !== undefined && (
    <div className="showcase-product-actions">{actions}</div>
  );
  return (
    <header
      className="showcase showcase-product-hero ui-showcase"
      data-part="product-hero"
      data-layout={layout}
    >
      <div className="showcase-product-grid">
        <div className="showcase-product-text">
          {!app && selection}
          <div className="showcase-product-heading">
            {wrapTile && lead != null ? wrapTile(lead) : lead}
            <div className="showcase-product-names">
              <Title id={titleId} className="showcase-product-title">
                {title}
              </Title>
              {app && selection}
              {subtitleCode !== undefined && (
                <p className="showcase-product-code">{subtitleCode}</p>
              )}
              {app && summary}
              {app && controls}
            </div>
          </div>
          {!app && summary}
          {tags !== undefined && tags.length > 0 && (
            <div className="showcase-card-tags">{tags}</div>
          )}
          {!app && controls}
          {facts !== undefined && <div className="showcase-product-facts">{facts}</div>}
        </div>
        {preview ? (
          <div className="showcase-product-media">
            <button
              type="button"
              className="showcase-product-preview"
              aria-label={preview.shot.caption || preview.shot.alt}
              aria-haspopup="dialog"
              onClick={preview.onOpen}
            >
              <PreviewImage
                key={preview.shot.src}
                shot={preview.shot}
                fallback={preview.fallback}
                eager
              />
            </button>
            {preview.shot.caption && (
              <p className="showcase-gallery-caption">{preview.shot.caption}</p>
            )}
          </div>
        ) : (
          cover != null && <div className="showcase-product-media">{cover}</div>
        )}
      </div>
    </header>
  );
}

export interface ProductShot {
  /** The picture at full size: what opens. */
  src: string;
  /** The small rendition the row draws; absent, the row draws `src`. */
  thumb?: string;
  /** Width candidates when the source declares its rendition sizes. */
  srcSet?: string;
  /** What the picture shows: its alternative text, and its caption when `caption` is absent. */
  alt: string;
  caption?: string;
}

/** Keep the original available to open even if its thumbnail fails. */
function PreviewImage({
  shot,
  fallback,
  eager = false,
}: {
  shot: ProductShot;
  fallback?: ReactNode;
  eager?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState<string>();
  const pending = fallback != null && !loaded;
  const srcSet = retry ? undefined : shot.srcSet;
  function handleError(event: SyntheticEvent<HTMLImageElement>) {
    setLoaded(false);
    if (retry || !shot.thumb || shot.thumb === shot.src) return;
    // A high-density display may have picked the original first. Try only the other size.
    const image = event.currentTarget;
    const original = new URL(shot.src, image.baseURI).href;
    setRetry((image.currentSrc || image.src) === original ? shot.thumb : shot.src);
  }
  return (
    <>
      {pending && (
        <span className="showcase-preview-fallback" aria-hidden>
          {fallback}
        </span>
      )}
      <img
        key={retry}
        src={retry ?? (eager ? shot.src : (shot.thumb ?? shot.src))}
        srcSet={srcSet}
        sizes={srcSet ? (eager ? "(max-width: 48rem) 100vw, 24rem" : "auto, 50vw") : undefined}
        alt={shot.alt}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
        aria-hidden={pending || undefined}
        onLoad={fallback != null ? () => setLoaded(true) : undefined}
        onError={fallback != null ? handleError : undefined}
      />
    </>
  );
}

export function ProductGallery({
  layout = "strip",
  shots,
  fallback,
  label,
  onOpen,
}: {
  /** A grid keeps captions fully visible on narrow screens. */
  layout?: "strip" | "grid";
  shots: readonly ProductShot[];
  /** The app icon shown until each screenshot loads. */
  fallback?: ReactNode;
  /** The row's accessible name ("Screenshots"). */
  label: string;
  /** Opens a shot large; without it each shot is a link to its picture. */
  onOpen?: (index: number, event: MouseEvent<HTMLElement>) => void;
}) {
  if (shots.length === 0) return null;
  return (
    <ul
      className="showcase showcase-gallery"
      data-part="gallery"
      data-layout={layout}
      aria-label={label}
    >
      {shots.map((shot, i) => {
        const picture = <PreviewImage shot={shot} fallback={fallback} />;
        return (
          <li key={shot.src} className="showcase-gallery-item">
            {onOpen !== undefined ? (
              <button
                type="button"
                className="showcase-gallery-open"
                aria-label={shot.alt}
                aria-haspopup="dialog"
                onClick={(e) => onOpen(i, e)}
              >
                {picture}
              </button>
            ) : (
              <a className="showcase-gallery-open" href={shot.src} target="_blank" rel="noreferrer">
                {picture}
              </a>
            )}
            {shot.caption !== undefined && (
              <p className="showcase-gallery-caption">{shot.caption}</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function ProductSection({
  title,
  actions,
  level = 2,
  children,
  className = "",
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "title"> & {
  title: ReactNode;
  /** Controls at the end of the title row. */
  actions?: ReactNode;
  level?: 2 | 3;
}) {
  const Title = level === 2 ? "h2" : "h3";
  return (
    <section {...rest} className={`showcase showcase-section ${className}`} data-part="section">
      <div className="showcase-section-head">
        <Title className="showcase-section-title">{title}</Title>
        {actions !== undefined && <div className="showcase-section-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export interface ProductPart {
  key: string;
  /** The part's mark: its kind's glyph, or its own icon. */
  mark: ReactNode;
  name: string;
  /** What kind of part it is, in a word ("Skill", "Workbench"). */
  kind: string;
  description?: string;
  /** What the reader can do with it here (open a workbench). */
  action?: ReactNode;
}

export function ProductParts({ parts }: { parts: readonly ProductPart[] }) {
  return (
    <ul className="showcase showcase-parts" data-part="parts">
      {parts.map((part) => (
        <li key={part.key} className="showcase-part">
          <span className="showcase-part-mark">{part.mark}</span>
          <div className="showcase-part-text">
            <p className="showcase-part-name">
              <span>{part.name}</span>
              <span className="showcase-part-kind">{part.kind}</span>
            </p>
            {part.description !== undefined && (
              <p className="showcase-part-desc">{part.description}</p>
            )}
          </div>
          {part.action !== undefined && <span className="showcase-part-action">{part.action}</span>}
        </li>
      ))}
    </ul>
  );
}

export function ProductPrompt({
  prompt,
  note,
  action,
}: {
  /** The prompt, as it will be sent. */
  prompt: string;
  /** One quiet line under it (which Skills it selects). */
  note?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="showcase showcase-prompt" data-part="prompt">
      <p className="showcase-prompt-text">{prompt}</p>
      {(note !== undefined || action !== undefined) && (
        <div className="showcase-prompt-foot">
          <div className="showcase-prompt-note">{note}</div>
          {action}
        </div>
      )}
    </div>
  );
}

export function ProductColumns({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="showcase showcase-columns" data-part="columns">
      <div className="showcase-columns-grid">
        <div className="showcase-columns-main">{children}</div>
        {aside !== undefined && <aside className="showcase-columns-aside">{aside}</aside>}
      </div>
    </div>
  );
}

/** The facts beside a product page: label and value pairs, ruled. */
export function ProductFacts({
  facts,
}: {
  facts: ReadonlyArray<{ label: string; value: ReactNode }>;
}) {
  return (
    <dl className="showcase showcase-facts" data-part="facts">
      {facts.map((fact) => (
        <div key={fact.label} className="showcase-fact">
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}
