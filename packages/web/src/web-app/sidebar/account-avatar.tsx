/**
 * The signed-in account's avatar on the kit: the uploaded picture, else the account's initial on
 * the kit's fallback disc. It is decorative wherever it sits (the trigger or the menu header next
 * to it names the account), so the image takes no alt text and the initial is hidden from screen
 * readers. `dot` hangs the update reminder on it: the menu it opens holds the App info row that
 * acts on it, and the trigger's own name and hint say what waits.
 */
import { Avatar, AvatarBadge, AvatarFallback, AvatarImage } from "@prismshadow/penguin-kit";
import { avatarInitial } from "@prismshadow/penguin-ui";

export interface AccountLike {
  userId: string;
  displayName?: string;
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
  const userId = user?.userId ?? "?";
  const who = user?.displayName ?? userId;
  return (
    <Avatar size={size} aria-hidden>
      {user?.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
      <AvatarFallback className="font-medium">{avatarInitial(who, userId)}</AvatarFallback>
      {dot && <AvatarBadge data-update-dot className="bg-info ring-sidebar" />}
    </Avatar>
  );
}

/** The update reminder on a sidebar row: a small dot in the info colour, its meaning in the row's name. */
export function UpdateDot({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      data-update-dot
      className={`inline-block size-2 shrink-0 rounded-full bg-info ${className}`}
    />
  );
}
