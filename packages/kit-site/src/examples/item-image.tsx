
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@prismshadow/penguin-kit"

const attachments = [
  {
    name: "login-error.png",
    session: "Refactor auth",
    size: "184 KB",
    src: "https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=120&auto=format&fit=crop&q=80",
  },
  {
    name: "dashboard-before.png",
    session: "Redesign the usage page",
    size: "1.2 MB",
    src: "https://images.unsplash.com/photo-1497215728101-856f4ea42174?w=120&auto=format&fit=crop&q=80",
  },
  {
    name: "whiteboard.jpg",
    session: "Plan the release",
    size: "640 KB",
    src: "https://images.unsplash.com/photo-1497366811353-6870744d04b2?w=120&auto=format&fit=crop&q=80",
  },
]

export function ItemImage() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <ItemGroup className="gap-4">
        {attachments.map((file) => (
          <Item
            key={file.name}
            variant="outline"
            render={<a href="#" />}
          >
            <ItemMedia variant="image">
              <img src={file.src} alt="" width={32} height={32} className="object-cover" />
            </ItemMedia>
            <ItemContent>
              <ItemTitle className="line-clamp-1 font-mono">{file.name}</ItemTitle>
              <ItemDescription>{file.session}</ItemDescription>
            </ItemContent>
            <ItemContent className="flex-none text-center">
              <ItemDescription>{file.size}</ItemDescription>
            </ItemContent>
          </Item>
        ))}
      </ItemGroup>
    </div>
  )
}
