/**
 * A few avatars overlapping in a row, then a "+n" for the rest: who is in a channel, which agents
 * a benchmark has tested. The avatars are decorative — the names belong to the caller's tooltip
 * or label, since a row of faces names nobody — while the count stays readable text.
 *
 * Each avatar is ringed in the canvas colour so overlapping tiles stay apart; the ring follows
 * the avatar's own outline (a disc for an account, the tile's fixed corner for an agent), which
 * is geometry of the tile rather than a theme radius.
 */
import { AgentAvatar, agentTileRadius } from "./agent-avatar";
import { UserAvatar } from "./user-avatar";

export interface AvatarStackItem {
  /** The stable id: an agent's colour hashes it; it keys the avatar in the row. */
  id: string;
  /** Display name, for the caller's tooltip or label; no avatar draws it. */
  name: string;
  /** Whose avatar: an agent's mascot (the default) or an account's disc. */
  kind?: "agent" | "user";
  /** The stored image: an account's, or an agent's own picture; absent, the default is drawn. */
  src?: string;
}

export function AvatarStack({
  items,
  max = 3,
  size,
  className = "",
}: {
  items: readonly AvatarStackItem[];
  /** How many avatars are drawn before the count takes over. */
  max?: number;
  /** Edge length of one avatar in pixels (an `ICON_SIZE` rung). */
  size: number;
  className?: string;
}) {
  const shown = items.slice(0, max);
  const rest = items.length - shown.length;
  return (
    <span className={`flex shrink-0 items-center gap-1 ${className}`}>
      <span className="flex -space-x-1" aria-hidden>
        {shown.map((item) => (
          <span
            key={`${item.kind ?? "agent"}:${item.id}`}
            className="flex shrink-0 ring-2 ring-canvas"
            style={{ borderRadius: item.kind === "user" ? "50%" : agentTileRadius(size) }}
          >
            {item.kind === "user" ? (
              <UserAvatar avatar={item.src} size={size} />
            ) : (
              <AgentAvatar id={item.id} size={size} src={item.src} />
            )}
          </span>
        ))}
      </span>
      {rest > 0 && <span className="text-xs tabular-nums text-fg-subtle">{`+${rest}`}</span>}
    </span>
  );
}
