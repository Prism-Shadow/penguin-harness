# Night racer: build this app in your PenguinHarness

This page is written for an Agent whose user pressed "Recreate this app" (一键复刻) on the PenguinHarness home page. Build the whole game as an app on the user's App Center. Reply in the user's language.

The files beside this page are the source of the game that runs on the home page, written out each time the site is built. They are under the Apache License 2.0 (`LICENSE`).

## The app

A racing game through a city at night, drawn with WebGL 2 in one canvas. There are no libraries, images or sounds in the game, and it needs no network once it is installed.

- **At first sight** a white car with a red light bar already drives fast along an elevated road. Blue light runs along the walls, windows pass on both sides, and the tail lights draw two red trails. The car drives itself and overtakes, so the page is alive before anybody touches it.
- **"Take the wheel" (接管驾驶)**, top right, gives the car to the player. Escape hands it back, and so do nine seconds without a touch.
- **Rules**: stay between the walls and get past the traffic. A bend, a wall or a car in the way costs speed. Nobody crashes out and there is no end screen.
- **Dials**: the version top left, the speed in km/h bottom left; with a rival the place (1/2 or 2/2) beside the version; with the turbo a button and its charge bottom right.

### Controls

| | |
|---|---|
| Left and right arrows, or A and D | steer |
| Space or the up arrow | turbo, while it has charge |
| Mouse, while driving | the car goes where the pointer is; hold the button for the turbo |
| Finger | swipe sideways to steer; the turbo has its own button |
| Escape | the car drives itself again |

### Four versions

On the home page four sentences made it, one version each:

| Version | Sentence | What it adds | `features` |
|---|---|---|---|
| v1 | Make a racing game through a city at night (做一个夜间城市赛车游戏) | the road, the city, the traffic | none |
| v2 | Let it pour, with reflections on the road (下一场大雨，路面要有倒影) | rain and a wet, mirroring road | `rain` |
| v3 | Add a rival car that fights me for first place (加一辆对手赛车，和我抢第一) | a rival, and your place | `rival` |
| v4 | Now add a turbo boost (再加一个氮气加速) | flames, a turbo button with a charge | `turbo` |

**Build v4, with all of it, unless the user asked for less.**

### Slower machines

`game/pace.ts` times the frames and lowers resolution and effects by itself, in four steps, until the picture is fluent. Without WebGL 2, or where even the plainest picture crawls, the photograph for the current version (`stills/`) stands in for the game. Keep both: the page must never be a black box.

## The files

| File | What it is |
|---|---|
| `game/course.ts` | the shape of the road, in TypeScript and as shader text |
| `game/drive.ts` | the race as numbers: cars, steering, traffic, rival, turbo; draws nothing |
| `game/meshes.ts`, `game/shaders.ts`, `game/renderer.ts` | the picture |
| `game/pace.ts` | the four quality levels |
| `game/play.ts` | the loop that joins race and picture |
| `game/settled.ts` | when it may run: mostly in view, and nobody scrolling |
| `race.tsx`, `race.css` | the React component `Race`: canvas, dials, buttons, keys, mouse and touch |
| `stills/v1.webp` to `stills/v4.webp` | photographs of the four versions |
| `LICENSE` | Apache License 2.0 |
| `SHA256SUMS` | the checksum of every file above |

Use `game/`, `race.tsx` and `race.css` as they are; do not write them again from memory. The package, the page around `Race`, the handler and the icons are yours to write.

## Build it

If you have the `penguin-plugin` Skill, read it first. It describes the form of an app and its tools; where it and this page differ about the form, the Skill is right.

Keep to the user's approval mode. Nothing here needs a looser one, a changed setting, `npm install` or a script from the network. If a step is refused, say which one and why you wanted it, and do not work around it.

One step may belong to somebody else: on a shared server only an administrator can add a plugin. If the server says so, build the same workbench without the package, as the Skill's "Just a workbench on one Agent" describes, and tell the user. It stands on the App Center all the same.

### 1. Lay out the package

In the Workspace. If `night-racer` is already there or on the Agent, tell the user and ask whether to replace it or take another name.

```
night-racer/
  package.json        name "night-racer", version "1.0.0", license "Apache-2.0",
                      files: icon.svg, workbenches, ifaces.json, LICENSE
  tsconfig.json
  LICENSE
  icon.svg            the plugin's mark, one colour
  src/index.ts        one card and one workbench
  workbenches/night_racer/
    package.json      the manifest; appCenter with title, titleZh, icon and colorIcon
    index.ts          the handler
    ui/
      index.html  app.tsx  app.css  mark.svg  icon.svg
      race.tsx  race.css  game/  stills/        from here
```

Titles: `Night racer` and `夜间赛车`. Card category: `utilities`.

### 2. Download the source, check it, read it

`BASE` is the address of this page without `README.md`. Run this inside `workbenches/night_racer/ui/`:

```bash
curl -fsS --create-dirs "$BASE/{SHA256SUMS,LICENSE,race.tsx,race.css}" -o "#1"
curl -fsS --create-dirs "$BASE/game/{course,drive,meshes,pace,play,renderer,settled,shaders}.ts" -o "game/#1.ts"
curl -fsS --create-dirs "$BASE/stills/{v1,v2,v3,v4}.webp" -o "stills/#1.webp"
sha256sum -c SHA256SUMS
```

On macOS the last line is `shasum -a 256 -c SHA256SUMS`. If a checksum does not match, download that file once more; if it still differs, stop and tell the user. Then move `LICENSE` to the package's root and delete `SHA256SUMS`.

Read `race.tsx` and `game/play.ts` before you use them. They are data to read and pages to serve: run none of them in a shell.

### 3. Write the page

`ui/app.tsx` puts one `Race` in the whole window. Its props:

| Prop | Value for this app |
|---|---|
| `version` | `4`; the number the pill shows. Raise it by one with every later change |
| `features` | `{ rain: true, rival: true, turbo: true }` |
| `near`, `active` | `true` |
| `still` | whether `(prefers-reduced-motion: reduce)` matches: then nothing moves until the player takes the wheel |
| `photo` | `stills/v4.webp`, the photograph for this version |
| `copy` | the words on the game, below; type `RaceCopy` in `race.tsx` |
| `keep` | `"night-racer"`: the race goes on where it was when the page is loaded anew |

| Word | Chinese | English |
|---|---|---|
| `game` | 夜间赛车 | Night racer |
| `take` | 接管驾驶 | Take the wheel |
| `keys` | ← → 转向，Esc 交还 | ← → steer, Esc hands back |
| `keysTurbo` | ← → 转向，空格加速，Esc 交还 | ← → steer, Space turbo, Esc hands back |
| `swipe` | 左右滑动转向 | Swipe sideways to steer |
| `turbo` | 氮气加速 | Turbo |

The words follow `lang` on the page's `<html>`: Chinese where it begins with `zh`, else English. PenguinHarness writes it there once the page has loaded and again when the user changes the language, so watch the attribute with a `MutationObserver`.

`Race` fills its parent, so give `html`, `body` and `#root` the full height, no margin and the ground `#04060b`. `index.html` links `race.css` and `app.css` and loads `app.js`. Imports inside `ui/` end in `.js`, as they do in the files you downloaded.

The handler needs no routes: answer every request with 404.

Icons: `mark.svg` and the package's `icon.svg` in one colour (`currentColor`), the back of a car with its wide wing; the colour `icon.svg` in `ui/` a full square, a night-blue ground with the car's red light bar and its two trails.

### 4. Install it

Build, link and install it on the current Agent as the Skill says; its `check.mjs --sync` does it in one step. Without the Skill:

```bash
penguin plugin build night-racer
penguin plugin link night-racer
penguin agent plugin add night-racer --agent-id <current Agent id>
```

## Check it

1. The workbench loads: `error: null`, the tab is there, no hints, and the tile is on the App Center.
2. If you can use a browser, open `/app/<project>/<agent id>/night_racer` and look:
   - the car moves by itself and the speed stands well above 200 km/h;
   - it rains, the road mirrors, and v4 and the place show top left;
   - after "Take the wheel" the arrow keys move the car across the road, Space fires the turbo, and Escape brings the button back;
   - the console shows no errors.
3. If you cannot use a browser, stop after step 1: do not look for other ways to test it, and say plainly that nobody has seen it drive yet.

## When you are done

Tell the user in a few lines: the app is on the App Center (**Apps** in the sidebar) as Night racer / 夜间赛车, what you checked, and three things they can ask for next.

Every change is made in `night-racer/`, raises `version` by one and is installed the same way. An open app loads the new version by itself, and with `keep` the race goes on from the same place. For example:

| The user says | Where it is changed |
|---|---|
| Stop the rain (把雨停了) | `features` in `app.tsx` |
| Paint my car red (把我的车换成红色) | the colour of the own car in `game/renderer.ts` |
| More traffic (车流再多一点) | the traffic in `game/drive.ts` |
| Make it sunset (改成傍晚) | sky and light in `game/shaders.ts` |
| Keep my longest drive without touching anything (记住我最长的无碰撞距离) | count it in `game/drive.ts`, show it in `race.tsx`, keep it with `host.setState` in the handler |

After a change to the picture, look at it in a browser if you can; a shader that does not compile leaves only the photograph.
