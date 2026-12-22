/**
 * The signed-in account's avatar on the kit: the uploaded picture, else the kit's default person
 * glyph on its fallback disc, never a letter of the name. It is decorative wherever it sits (the
 * trigger or the menu header next to it names the account), so the image takes no alt text and
 * the whole avatar is hidden from screen readers. `dot` hangs the update reminder on it: the menu
 * it opens holds the App info row that acts on it, and the trigger's own name and hint say what
 * waits.
 */
import { Avatar, AvatarBadge, AvatarFallback, AvatarImage } from "@prismshadow/penguin-kit";

export interface AccountLike {
  avatar?: string;
}

export function AccountAvatar({
  user,
  size = "sm",
  dot = false,
}: {
  user: AccountLike | null | undefined;
  size?: "sm" | "default" | "lg";
  dot?: boolean;
}) {
  return (
    <Avatar size={size} aria-hidden>
      {user?.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
      <AvatarFallback />
      {dot && <AvatarBadge data-update-dot className={`bg-info ring-sidebar ${DOT_ARRIVES}`} />}
    </Avatar>
  );
}

/**
 * A reminder that arrives fades in, opacity only, on the kit's effects.fast spring (the UI
 * package's `anim-fade`, which stays a fade under reduced motion).
 */
const DOT_ARRIVES = "anim-fade";

/** The update reminder on a sidebar row: a small dot in the info colour, its meaning in the row's name. */
export function UpdateDot({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      data-update-dot
      className={`inline-block size-1.5 shrink-0 rounded-full bg-info ${DOT_ARRIVES} ${className}`}
    />
  );
}
