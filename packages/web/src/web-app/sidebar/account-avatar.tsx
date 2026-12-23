/**
 * The signed-in account's avatar on the kit: the uploaded picture, else the kit's default person
 * glyph on its fallback disc, never a letter of the name. It is decorative wherever it sits (the
 * trigger or the menu header next to it names the account), so the image takes no alt text and
 * the whole avatar is hidden from screen readers.
 */
import { Avatar, AvatarFallback, AvatarImage } from "@prismshadow/penguin-kit";

export interface AccountLike {
  avatar?: string;
}

export function AccountAvatar({
  user,
  size = "sm",
}: {
  user: AccountLike | null | undefined;
  size?: "sm" | "default" | "lg";
}) {
  return (
    <Avatar size={size} aria-hidden>
      {user?.avatar !== undefined && <AvatarImage src={user.avatar} alt="" />}
      <AvatarFallback />
    </Avatar>
  );
}
