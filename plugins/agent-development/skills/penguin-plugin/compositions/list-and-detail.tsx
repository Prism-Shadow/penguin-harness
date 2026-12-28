// A list at the left and the chosen thing at the right; on a phone one of the two, with a way back.
// Each thing has a drawing made from its own fields: small in the list, large where it is open.
// Take it where people go through many things and read each: records, messages, contacts, notes.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Album`, `Sleeve` (draw your own subject), what the right side shows and TEXT; delete `Example`.
// What to draw, and how large things are: reference/design.md. Long names: kit/flows/long-content.md.
import { useState } from "react";
import { CircleAlertIcon, Disc3Icon, PlayIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Button, Empty, EmptyHeader, EmptyMedia, EmptyTitle,
  Item, ItemContent, ItemDescription, ItemTitle, ListDetail, ListDetailBack, ListDetailContent,
  ListDetailList, Skeleton, useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

type Album = {
  id: string;
  name: string;
  by: string;
  year: number;
  /** Ground, first and second color of the sleeve. */
  colors: [string, string, string];
  tracks: { name: string; seconds: number }[];
};

const en = {
  albums: "Records",
  count: (count: number) => (count === 1 ? "1 record" : `${count} records`),
  facts: (count: number, minutes: number) =>
    `${count === 1 ? "1 track" : `${count} tracks`} · ${minutes} min`,
  play: "Put it on",
  longest: "longest",
  empty: "No records yet",
  loadFailed: "The records couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    albums: "唱片",
    count: (count) => `${count} 张唱片`,
    facts: (count, minutes) => `${count} 首 · ${minutes} 分钟`,
    play: "放这张",
    longest: "最长",
    empty: "还没有唱片",
    loadFailed: "唱片加载失败",
    again: "重试",
  },
};

/** A sleeve with its record half drawn out: a bar for each track, as long as the track is. */
function Sleeve({ album, className }: { album: Album; className?: string }) {
  const [ground, first, second] = album.colors;
  const longest = Math.max(...album.tracks.map((track) => track.seconds), 1);
  const high = 120 / Math.max(album.tracks.length, 1);
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden="true">
      <rect width="200" height="200" fill={ground} />
      <circle cx="146" cy="104" r="74" fill="#000" opacity=".12" />
      <circle cx="140" cy="98" r="74" fill="#1d1b1a" />
      {[62, 52, 42].map((r) => (
        <circle key={r} cx="140" cy="98" r={r} fill="none" stroke="#fff" strokeOpacity=".14" />
      ))}
      <circle cx="140" cy="98" r="27" fill={first} />
      <circle cx="140" cy="98" r="5" fill={ground} />
      <path d="M0 0H128V200H0Z" fill={ground} />
      {album.tracks.map((track, i) => (
        <rect
          key={track.name}
          x="0"
          y={40 + i * high}
          width={30 + (80 * track.seconds) / longest}
          height={high * 0.62}
          fill={i % 2 ? second : first}
        />
      ))}
    </svg>
  );
}

const time = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

type Props = {
  /** `null` while they load. */
  albums: Album[] | null;
  failed?: boolean;
  again: () => void;
  play: (album: Album) => void;
};

export function RecordShelf({ albums, failed, again, play }: Props) {
  const t = TEXT[useKitLocale()];
  const [chosen, setChosen] = useState("");
  // On a narrow page: whether the chosen one shows, instead of the list.
  const [open, setOpen] = useState(false);

  if (!albums)
    return failed ? (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    ) : (
      <div
        aria-busy="true"
        className="flex max-w-72 animate-in flex-col gap-4 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        {[1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-14 w-full" />
        ))}
      </div>
    );
  // The first one, until somebody chooses, and when the chosen one is gone.
  const album = albums.find((one) => one.id === chosen) ?? albums[0];
  if (!album)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Disc3Icon />
          </EmptyMedia>
          <EmptyTitle>{t.empty}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  const seconds = album.tracks.reduce((sum, track) => sum + track.seconds, 0);
  const longest = Math.max(...album.tracks.map((track) => track.seconds));

  return (
    <ListDetail open={open} onOpenChange={setOpen}>
      <ListDetailList aria-label={t.albums}>
        <p className="px-2 pb-2 text-sm text-muted-foreground">{t.count(albums.length)}</p>
        <ul className="flex flex-col gap-1">
          {albums.map((one) => (
            <Item key={one.id} render={<li />} size="sm" selected={one === album}>
              <Sleeve album={one} className="size-14 shrink-0 rounded-md" />
              <ItemContent>
                <ItemTitle
                  className="text-base"
                  render={
                    <button
                      type="button"
                      aria-current={one === album || undefined}
                      data-active={one === album || undefined}
                      onClick={() => {
                        setChosen(one.id);
                        setOpen(true);
                      }}
                    />
                  }
                >
                  {one.name}
                </ItemTitle>
                <ItemDescription>{one.by}</ItemDescription>
              </ItemContent>
            </Item>
          ))}
        </ul>
      </ListDetailList>
      <ListDetailContent>
        <ListDetailBack>{t.albums}</ListDetailBack>
        <article className="flex flex-col gap-8">
          <header className="flex flex-wrap items-end gap-x-8 gap-y-5">
            <Sleeve album={album} className="size-32 shrink-0 rounded-xl sm:size-52" />
            <div className="flex min-w-0 flex-1 basis-64 flex-col items-start gap-2">
              <p className="text-base text-muted-foreground">
                {album.by} · {album.year}
              </p>
              <h2 className="font-serif text-3xl font-semibold wrap-anywhere sm:text-5xl">
                {album.name}
              </h2>
              <p className="text-base">{t.facts(album.tracks.length, Math.round(seconds / 60))}</p>
              <Button className="mt-2" onClick={() => play(album)}>
                <PlayIcon />
                {t.play}
              </Button>
            </div>
          </header>
          <ol className="divide-y">
            {album.tracks.map((track, i) => (
              <li key={track.name} className="flex items-baseline gap-4 py-3 text-base">
                <span className="w-7 shrink-0 font-serif text-2xl text-muted-foreground">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 wrap-anywhere">{track.name}</span>
                {track.seconds === longest && album.tracks.length > 2 ? (
                  <span className="text-sm text-muted-foreground">{t.longest}</span>
                ) : null}
                <span className="tabular-nums">{time(track.seconds)}</span>
              </li>
            ))}
          </ol>
        </article>
      </ListDetailContent>
    </ListDetail>
  );
}

// Example data. Your page passes what its handler has.
export function Example(props: Partial<Props>) {
  const zh = useKitLocale() === "zh";
  const tracks = (names: string[], ...seconds: number[]) =>
    names.map((name, i) => ({ name, seconds: seconds[i] ?? 200 }));
  // prettier-ignore
  const albums: Album[] = [
    { id: "1", name: zh ? "夜航" : "Night Crossing", by: zh ? "示例四重奏" : "Example Quartet", year: 1974, colors: ["#e9c46a", "#c8452d", "#264653"], tracks: tracks(zh ? ["离港", "长浪", "灯塔", "无线电", "靠岸"] : ["Leaving Port", "Long Swell", "Lighthouse", "Radio", "Landfall"], 214, 421, 187, 95, 302) },
    { id: "2", name: zh ? "屋顶的早晨" : "Rooftop Morning", by: zh ? "示例合唱团" : "Example Choir", year: 1988, colors: ["#9cc5c9", "#f7f3e8", "#d5573b"], tracks: tracks(zh ? ["鸽子", "晾衣绳", "第一班车"] : ["Pigeons", "Washing Line", "First Tram"], 160, 250, 330) },
    { id: "3", name: zh ? "慢火车" : "Slow Train", by: zh ? "示例乐队" : "Example Band", year: 1969, colors: ["#40513b", "#edf1d6", "#e08e45"], tracks: tracks(zh ? ["道口", "车窗", "隧道", "终点站"] : ["Crossing", "Window Seat", "Tunnel", "Terminus"], 280, 190, 410, 150) },
    { id: "4", name: zh ? "玻璃温室" : "Glasshouse", by: zh ? "示例三重奏" : "Example Trio", year: 2003, colors: ["#d8a7b1", "#5b2333", "#f7f4f3"], tracks: tracks(zh ? ["雾", "蕨", "正午"] : ["Mist", "Fern", "Noon"], 345, 120, 260) },
  ];
  return <RecordShelf albums={albums} again={() => {}} play={() => {}} {...props} />;
}
