/**
 * The path capsule as penguin-ui draws it, for the conversation's rows that are not drawn with the
 * kit yet (path-capsule.tsx has the kit's, for its replies, and goes through the same pass). It goes
 * with the last of them.
 */
import { useContext, useMemo, type ReactNode } from "react";

import type { Components } from "react-markdown";
import {
  CopiedStatus,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  MdExtensionsProvider,
  useCopied,
} from "@prismshadow/penguin-ui";
import type { MdExtensions } from "@prismshadow/penguin-ui";
import { S, STAT_ICONS } from "@prismshadow/penguin-web/internal";

import {
  OpenCitedFileContext,
  PATH_COMPONENTS,
  PathCapsulesProvider as KitCapsulesProvider,
  remarkPathCapsules,
  textOf,
} from "./path-capsule";
import { pathKind, pathLabel } from "./path-capsules";

/** One data path as a capsule, reading `label` when the writer named it. */
function PathCapsule({ path, label }: { path: string; label?: string }) {
  const { copied, flash } = useCopied();
  const open = useContext(OpenCitedFileContext);
  const file = pathKind(path) === "file";
  const opens = open !== null && file;
  const glyph = copied ? STAT_ICONS.check : file ? ICONS.file : ICONS.folder;
  const hint = opens ? S.company.pathCapsule.openHint(path) : S.company.pathCapsule.hint(path);
  return (
    <>
      <button
        type="button"
        data-tooltip={copied ? S.common.copied : hint}
        data-tooltip-extra
        aria-label={opens ? S.company.pathCapsule.open(path) : S.company.pathCapsule.copy(path)}
        onClick={() =>
          opens ? open({ path, ...(label !== undefined ? { label } : {}) }) : flash(path)
        }
        // Baseline-aligned on the label, so the capsule sits on the sentence's line; the glyph
        // centres itself instead of dragging the baseline down to its own bottom edge.
        className="inline-flex max-w-full items-baseline gap-1 rounded bg-gray-100 px-1 text-gray-700 transition-colors duration-150 hover:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400/40 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
      >
        <GlyphIcon
          d={glyph}
          size={ICON_SIZE.inlineGlyph}
          className="self-center text-gray-500 dark:text-gray-400"
        />
        <span className="min-w-0 truncate">{label ?? pathLabel(path)}</span>
      </button>
      <CopiedStatus copied={copied} />
    </>
  );
}

function CapsuleNode({ children, ...props }: { children?: ReactNode; "data-label"?: string }) {
  return <PathCapsule path={textOf(children)} label={props["data-label"]} />;
}

// Read as it is drawn: the two files import each other through the package's face.
const components = (): Components => ({ [Object.keys(PATH_COMPONENTS)[0]!]: CapsuleNode });

export function PathCapsulesProvider({
  projectId,
  children,
}: {
  projectId: string | null;
  children: ReactNode;
}) {
  const extensions = useMemo<MdExtensions>(
    () => ({
      plugins: [[remarkPathCapsules, { projectId, links: false }]],
      components: components(),
    }),
    [projectId],
  );
  return (
    <KitCapsulesProvider projectId={projectId}>
      <MdExtensionsProvider extensions={extensions}>{children}</MdExtensionsProvider>
    </KitCapsulesProvider>
  );
}
