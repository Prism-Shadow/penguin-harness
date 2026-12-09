import { Image } from "@prismshadow/penguin-kit"

const states = [
  { caption: "Loaded", src: "images/ice-shelf.svg", alt: "Ice shelf" },
  { caption: "Failed", src: "images/missing.png", alt: "Screenshot of the settings page" },
  { caption: "Shown whole", src: "images/sidebar-menu.png", alt: "Screenshot of the sidebar menu", outline: true },
]

export function ImageStates() {
  return (
    <div className="grid w-full max-w-md grid-cols-3 gap-3">
      {states.map((state) => (
        <figure key={state.caption} className="flex flex-col gap-2">
          <Image
            src={`${import.meta.env.BASE_URL}${state.src}`}
            alt={state.alt}
            variant={state.outline ? "outline" : undefined}
            className={state.outline ? "aspect-square [&_img]:object-contain" : "aspect-square"}
          />
          <figcaption className="text-muted-foreground text-center text-xs">{state.caption}</figcaption>
        </figure>
      ))}
    </div>
  )
}
